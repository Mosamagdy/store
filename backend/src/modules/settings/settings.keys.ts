/** Setting keys with typed defaults. Values are stored as JSON in the Setting table. */
export const SettingKeys = {
  STORE_NAME: 'store.name',
  STORE_CURRENCY: 'store.currency',
  VAT_PERCENT: 'pricing.vatPercent',
  FREE_SHIPPING_THRESHOLD_CENTS: 'shipping.freeShippingThresholdCents',
  DEFAULT_ORDER_EXPIRY_MINUTES: 'orders.expiryMinutes',
  MAINTENANCE_MODE: 'store.maintenanceMode',
} as const;

export type SettingKey = (typeof SettingKeys)[keyof typeof SettingKeys];

export const SETTING_DEFAULTS: Record<SettingKey, unknown> = {
  [SettingKeys.STORE_NAME]: 'Elixir Labs',
  [SettingKeys.STORE_CURRENCY]: 'EGP',
  [SettingKeys.VAT_PERCENT]: 0,
  [SettingKeys.FREE_SHIPPING_THRESHOLD_CENTS]: 0,
  [SettingKeys.DEFAULT_ORDER_EXPIRY_MINUTES]: 60,
  [SettingKeys.MAINTENANCE_MODE]: false,
};

/** Which keys are safe to expose on GET /settings/public. */
export const PUBLIC_SETTING_KEYS: SettingKey[] = [
  SettingKeys.STORE_NAME,
  SettingKeys.STORE_CURRENCY,
  SettingKeys.VAT_PERCENT,
  SettingKeys.FREE_SHIPPING_THRESHOLD_CENTS,
];
