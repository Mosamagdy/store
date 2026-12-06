import { OrderStatusEnum } from '../enums/order-status.enum';

export interface OrderLineInterface {
  sku: string;
  qty: number;
  unitPrice: number;
}

export interface OrderInterface {
  id: string;
  number: string;
  customerName: string;
  status: OrderStatusEnum;
  placedOn: string;
  lines: readonly OrderLineInterface[];
}
