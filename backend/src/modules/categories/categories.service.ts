import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { slugify } from '../../common/utils/slug.util.js';
import type { Lang } from '../../common/utils/i18n.util.js';
import type { CreateCategoryDto } from './dto/create-category.dto.js';
import type { UpdateCategoryDto } from './dto/update-category.dto.js';

export interface PublicCategory {
  id: string;
  slug: string;
  name: string;
  image: string | null;
  productCount: number;
}

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Active categories with the number of LIVE products each carries. */
  async listPublic(lang: Lang): Promise<PublicCategory[]> {
    const rows = await this.prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      include: { _count: { select: { products: { where: { status: 'LIVE' } } } } },
    });
    return rows
      .map((c) => ({
        id: c.id,
        slug: c.slug,
        name: lang === 'ar' ? c.nameAr : c.nameEn,
        image: c.image,
        productCount: c._count.products,
      }))
      .filter((c) => c.productCount > 0);
  }

  listAdmin() {
    return this.prisma.category.findMany({
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      include: { _count: { select: { products: true } } },
    });
  }

  async getOne(id: string) {
    const c = await this.prisma.category.findUnique({
      where: { id },
      include: { _count: { select: { products: true } } },
    });
    if (!c) throw new NotFoundException('Category not found');
    return c;
  }

  async create(dto: CreateCategoryDto, adminId: string) {
    const slug = await this.ensureUniqueSlug(dto.slug ?? slugify(dto.nameEn));
    const created = await this.prisma.category.create({
      data: {
        slug,
        nameEn: dto.nameEn,
        nameAr: dto.nameAr,
        image: dto.image ?? null,
        sortOrder: dto.sortOrder ?? 0,
        isActive: dto.isActive ?? true,
      },
    });
    await this.audit.log({ entity: 'Category', entityId: created.id, action: 'CREATE', after: dto, userId: adminId });
    return created;
  }

  async update(id: string, dto: UpdateCategoryDto, adminId: string) {
    await this.getOne(id);
    const slug = dto.slug ? await this.ensureUniqueSlug(dto.slug, id) : undefined;
    const updated = await this.prisma.category.update({
      where: { id },
      data: {
        nameEn: dto.nameEn,
        nameAr: dto.nameAr,
        image: dto.image,
        sortOrder: dto.sortOrder,
        isActive: dto.isActive,
        slug,
      },
    });
    await this.audit.log({ entity: 'Category', entityId: id, action: 'UPDATE', after: dto, userId: adminId });
    return updated;
  }

  /** Soft delete: refuse when products still reference the category. */
  async deactivate(id: string, adminId: string) {
    const withCount = await this.getOne(id);
    if (withCount._count.products > 0) {
      throw new BadRequestException('Category still contains products');
    }
    await this.prisma.category.update({ where: { id }, data: { isActive: false } });
    await this.audit.log({ entity: 'Category', entityId: id, action: 'DEACTIVATE', userId: adminId });
    return { id, isActive: false };
  }

  private async ensureUniqueSlug(base: string, excludeId?: string): Promise<string> {
    const slug = slugify(base) || 'category';
    const clash = await this.prisma.category.findFirst({
      where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    if (!clash) return slug;
    let i = 2;
    // Bounded de-dup loop; slugs are small in practice.
    while (await this.prisma.category.findFirst({ where: { slug: `${slug}-${i}` }, select: { id: true } })) {
      i += 1;
      if (i > 1000) throw new BadRequestException('Could not derive a unique slug');
    }
    return `${slug}-${i}`;
  }
}
