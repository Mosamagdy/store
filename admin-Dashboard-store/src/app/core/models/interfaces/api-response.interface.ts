export interface ApiResponseInterface<T = unknown> {
  data: T;
  message: string;
}
