// Single source of truth is @/contexts/AuthContext (shared Rodeoapps.pro profile + suite entitlement).
// This path exists so screens ported from BarrelConnect keep their import.
export { AuthProvider, useAuth } from '@/contexts/AuthContext';
