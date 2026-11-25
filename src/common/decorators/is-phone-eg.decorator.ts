import { registerDecorator, ValidationOptions } from 'class-validator';
import { isValidPhoneEg } from '../utils/phone.util.js';

/** Validates an Egyptian mobile number (normalized form accepted). */
export function IsPhoneEg(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'isPhoneEg',
      target: object.constructor,
      propertyName,
      options: { message: 'Not a valid Egyptian mobile number', ...validationOptions },
      validator: {
        validate(value: unknown): boolean {
          return typeof value === 'string' && isValidPhoneEg(value);
        },
      },
    });
  };
}
