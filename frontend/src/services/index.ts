import { AuthServiceContract } from './authService';
import { SalonServiceContract } from './salonService';
import { httpAuthService } from './http/httpAuthService';
import { httpSalonService } from './http/httpSalonService';

export const authService: AuthServiceContract = httpAuthService;
export const salonService: SalonServiceContract = httpSalonService;

export * from './authService';
export * from './salonService';
