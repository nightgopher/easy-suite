// Shared by the browser and the download Worker. This flag is not an identity.
export const optOutName = '__Secure-hwj_stats_off';
export const primaryDomain = 'hwj123hwj.asia';

export function optedOut(cookies: string | null) {
  return cookies?.split(';').some(part => part.trim() === optOutName + '=1') ?? false;
}
