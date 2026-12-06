import { UserRoleEnum } from '../enums/user-role.enum';

export interface UserInterface {
  id: string;
  name: string;
  email: string;
  role: UserRoleEnum;
  title: string;
}
