import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class ProductImagesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Replaces image ordering; exactly one primary is enforced. */
  async reorder(productId: string, orderedIds: string[]): Promise<{ id: string; sortOrder: number; isPrimary: boolean }[]> {
    const owned = await this.prisma.productImage.findMany({
      where: { productId },
      select: { id: true },
    });
    const ownedIds = new Set(owned.map((i) => i.id));
    for (const id of orderedIds) {
      if (!ownedIds.has(id)) throw new NotFoundException(`Image ${id} does not belong to this product`);
    }
    const updated = await this.prisma.$transaction(
      orderedIds.map((id, index) =>
        this.prisma.productImage.update({
          where: { id },
          data: { sortOrder: index, isPrimary: index === 0 },
          select: { id: true, sortOrder: true, isPrimary: true },
        }),
      ),
    );
    return updated;
  }

  async setPrimary(productId: string, imageId: string) {
    const image = await this.prisma.productImage.findFirst({ where: { id: imageId, productId } });
    if (!image) throw new NotFoundException('Image not found for this product');
    await this.prisma.$transaction([
      this.prisma.productImage.updateMany({ where: { productId }, data: { isPrimary: false } }),
      this.prisma.productImage.update({ where: { id: imageId }, data: { isPrimary: true } }),
    ]);
    return { id: imageId, isPrimary: true };
  }

  async remove(productId: string, imageId: string) {
    const deleted = await this.prisma.productImage.deleteMany({ where: { id: imageId, productId } });
    if (deleted.count === 0) throw new NotFoundException('Image not found for this product');
    return { id: imageId, deleted: true };
  }
}
