import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { normalizePhoneEg } from '../../common/utils/phone.util.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { ShippingAddressDto } from './dto/shipping-address.dto.js';
import type { CustomerInfoDto } from './dto/customer-info.dto.js';

/** Everything the order snapshot needs about the buyer and where it ships. */
export interface ResolvedCustomer {
  userId: string | null;
  isGuest: boolean;
  /**
   * Buyer email snapshotted on every order (account email for signed-in
   * users) so notifications and order tracking have one uniform lookup path.
   */
  email: string;
  guestPhone: string | null;
  receiverName: string;
  receiverPhone: string | null;
  /** Governorate code, denormalized onto the order for filtering. */
  governorate: string;
  /** Immutable address captured at purchase time. */
  addressSnapshot: Record<string, string | null>;
}

/**
 * Resolves buyer identity + shipping snapshot for checkout.
 *  - Authenticated + addressId  → snapshot the caller's own saved address.
 *  - Authenticated, no addressId → snapshot the inline shippingAddress.
 *  - Guest                      → require email + phone, snapshot inline address.
 * Never trusts anything the client sends beyond identifiers it owns.
 */
@Injectable()
export class CheckoutCustomerService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    user: AuthenticatedUser | undefined,
    shippingAddress: ShippingAddressDto,
    customer?: CustomerInfoDto,
    addressId?: string,
  ): Promise<ResolvedCustomer> {
    if (user && !user.isGuest) {
      return this.forUser(user, shippingAddress, customer, addressId);
    }
    return this.forGuest(shippingAddress, customer);
  }

  private async forUser(
    user: AuthenticatedUser,
    shippingAddress: ShippingAddressDto,
    customer: CustomerInfoDto | undefined,
    addressId: string | undefined,
  ): Promise<ResolvedCustomer> {
    if (addressId) {
      const address = await this.prisma.address.findUnique({ where: { id: addressId } });
      if (!address) throw new NotFoundException('Saved address not found');
      if (address.userId !== user.id) throw new ForbiddenException('Address does not belong to you');
      return {
        userId: user.id,
        isGuest: false,
        email: user.email,
        guestPhone: null,
        receiverName: address.receiverName,
        receiverPhone: normalizePhoneEg(address.phone),
        governorate: address.governorate,
        addressSnapshot: {
          governorate: address.governorate,
          city: address.city ?? null,
          street: address.street,
          building: address.building ?? null,
          landmark: null,
        },
      };
    }
    const phone = this.resolvePhone(customer?.phone);
    return {
      userId: user.id,
      isGuest: false,
      email: user.email,
      guestPhone: null,
      receiverName: customer?.name ?? user.email,
      receiverPhone: phone,
      governorate: shippingAddress.governorateCode,
      addressSnapshot: this.snapshotFromDto(shippingAddress),
    };
  }

  private forGuest(
    shippingAddress: ShippingAddressDto,
    customer: CustomerInfoDto | undefined,
  ): ResolvedCustomer {
    const email = customer?.email?.trim();
    const phone = normalizePhoneEg(customer?.phone ?? '');
    if (!email) throw new BadRequestException('Guest checkout requires an email');
    if (!phone) throw new BadRequestException('Guest checkout requires a valid phone number');
    return {
      userId: null,
      isGuest: true,
      email: email.toLowerCase(),
      guestPhone: phone,
      receiverName: customer?.name?.trim() || email,
      receiverPhone: phone,
      governorate: shippingAddress.governorateCode,
      addressSnapshot: this.snapshotFromDto(shippingAddress),
    };
  }

  private snapshotFromDto(dto: ShippingAddressDto): Record<string, string | null> {
    return {
      governorate: dto.governorateCode,
      city: dto.city,
      street: dto.street,
      building: dto.building ?? null,
      landmark: dto.landmark ?? null,
    };
  }

  private resolvePhone(raw?: string): string | null {
    return raw ? normalizePhoneEg(raw) : null;
  }
}
