import { UnauthorizedException, NotFoundException } from '@nestjs/common';
import { ReviewsService } from './reviews.service.js';

describe('ReviewsService (QA-0056)', () => {
  function setup(overrides: {
    existingUser?: { id: string; isGuest: boolean } | null;
    product?: { id: string } | null;
  } = {}) {
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(
          overrides.product === undefined ? { id: 'prod-1' } : overrides.product,
        ),
        update: jest.fn().mockResolvedValue({}),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue(
          overrides.existingUser === undefined ? null : overrides.existingUser,
        ),
        create: jest.fn().mockResolvedValue({ id: 'guest-new' }),
      },
      review: {
        upsert: jest.fn().mockResolvedValue({
          id: 'rev-1',
          productId: 'prod-1',
          rating: 5,
          comment: 'great',
          createdAt: new Date('2024-01-01'),
          user: { name: 'Guest' },
        }),
        aggregate: jest.fn().mockResolvedValue({
          _avg: { rating: 5 },
          _count: { rating: 1 },
        }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      orderItem: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const service = new ReviewsService(prisma as never);
    return { service, prisma };
  }

  it('refuses to bind a public create to an existing non-guest account by email', async () => {
    const { service, prisma } = setup({
      existingUser: { id: 'victim', isGuest: false },
    });

    await expect(
      service.create({
        productId: 'prod-1',
        rating: 1,
        email: 'victim@example.com',
        name: 'Attacker',
        comment: 'hacked',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(prisma.review.upsert).not.toHaveBeenCalled();
  });

  it('creates a dedicated guest when email is unused', async () => {
    const { service, prisma } = setup({ existingUser: null });

    await service.create({
      productId: 'prod-1',
      rating: 5,
      email: 'new-guest@example.com',
      name: 'New',
      comment: 'nice',
    });

    expect(prisma.user.create).toHaveBeenCalled();
    expect(prisma.review.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productId_userId: { productId: 'prod-1', userId: 'guest-new' } },
      }),
    );
  });

  it('uses the authenticated user id and never looks up by email', async () => {
    const { service, prisma } = setup();

    await service.create(
      {
        productId: 'prod-1',
        rating: 4,
        email: 'ignored@example.com',
        comment: 'ok',
      },
      { id: 'auth-user', email: 'auth@example.com' },
    );

    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.review.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productId_userId: { productId: 'prod-1', userId: 'auth-user' } },
      }),
    );
  });

  it('404s when the product is missing or soft-deleted', async () => {
    const { service } = setup({ product: null });
    await expect(
      service.create({ productId: 'gone', rating: 5 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
