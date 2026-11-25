import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { normalizePhoneEg } from '../../common/utils/phone.util.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { CreateAddressDto } from './dto/create-address.dto.js';
import type { UpdateAddressDto } from './dto/update-address.dto.js';

/**
 * Saved shipping addresses. Ownership is always scoped by userId in the query,
 * so one user can never read or mutate another's addresses.
 */
@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  list(user: AuthenticatedUser) {
    return this.prisma.address.findMany({
      where: { userId: user.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getOne(user: AuthenticatedUser, id: string) {
    const address = await this.prisma.address.findFirst({ where: { id, userId: user.id } });
    if (!address) throw new NotFoundException('Address not found');
    return address;
  }

  async create(user: AuthenticatedUser, dto: CreateAddressDto) {
    const phone = normalizePhoneEg(dto.phone);
    if (!phone) throw new BadRequestException('Phone number is not a valid Egyptian mobile');
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.address.count({ where: { userId: user.id } });
      const makeDefault = dto.isDefault ?? count === 0;
      if (makeDefault) await tx.address.updateMany({ where: { userId: user.id }, data: { isDefault: false } });
      return tx.address.create({
        data: {
          userId: user.id,
          label: dto.label ?? null,
          receiverName: dto.receiverName,
          phone,
          governorate: dto.governorate,
          city: dto.city ?? null,
          street: dto.street,
          building: dto.building ?? null,
          isDefault: makeDefault,
        },
      });
    });
  }

  async update(user: AuthenticatedUser, id: string, dto: UpdateAddressDto) {
    await this.getOne(user, id);
    const phone = dto.phone !== undefined ? normalizePhoneEg(dto.phone) : undefined;
    if (dto.phone !== undefined && !phone) {
      throw new BadRequestException('Phone number is not a valid Egyptian mobile');
    }
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) await tx.address.updateMany({ where: { userId: user.id }, data: { isDefault: false } });
      return tx.address.update({
        where: { id },
        data: {
          label: dto.label,
          receiverName: dto.receiverName,
          phone: phone ?? undefined,
          governorate: dto.governorate,
          city: dto.city,
          street: dto.street,
          building: dto.building,
          isDefault: dto.isDefault,
        },
      });
    });
  }

  async setDefault(user: AuthenticatedUser, id: string) {
    await this.getOne(user, id);
    await this.prisma.$transaction([
      this.prisma.address.updateMany({ where: { userId: user.id }, data: { isDefault: false } }),
      this.prisma.address.update({ where: { id }, data: { isDefault: true } }),
    ]);
    return this.getOne(user, id);
  }

  async remove(user: AuthenticatedUser, id: string) {
    await this.getOne(user, id);
    await this.prisma.address.delete({ where: { id } });
    return { id, deleted: true };
  }
}
