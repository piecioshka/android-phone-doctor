import type { PhoneDoctorApi } from '../shared/api';

declare global {
  interface Window {
    phoneDoctor: PhoneDoctorApi;
  }
}
