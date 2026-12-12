// Vero Gold: premium perks (themes and theme customisation for now).
//
// There's no paid plan yet, so Vero Gold is open to everyone during the launch
// window below. When a paid plan arrives, set `entitled` from the server (for
// example a `profiles.gold_until` column) and premium themes lock again for
// people without it once the window closes. Their saved choice falls back to the
// free theme automatically.

import { create } from 'zustand';

/** Last day (inclusive, UTC) that Vero Gold themes are free for everyone. */
export const GOLD_FREE_UNTIL = '2027-01-31';

const freeUntilMs = Date.parse(`${GOLD_FREE_UNTIL}T23:59:59Z`);

interface PremiumState {
  /** Set from the account once paid plans exist. */
  entitled: boolean;
  setEntitled: (v: boolean) => void;
}

export const usePremiumStore = create<PremiumState>()((set) => ({
  entitled: false,
  setEntitled: (entitled) => set({ entitled }),
}));

export function launchOfferActive(now = Date.now()): boolean {
  return now <= freeUntilMs;
}

export function hasGold(now = Date.now()): boolean {
  return usePremiumStore.getState().entitled || launchOfferActive(now);
}

/** Reactive: true when the user can use Vero Gold perks. */
export function useGold(): { active: boolean; launchOffer: boolean; entitled: boolean } {
  const entitled = usePremiumStore((s) => s.entitled);
  const launchOffer = launchOfferActive();
  return { active: entitled || launchOffer, launchOffer, entitled };
}

/** "31 Jan 2027" in the user's locale. */
export function freeUntilLabel(locale?: string): string {
  try {
    return new Date(freeUntilMs).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  } catch {
    return GOLD_FREE_UNTIL;
  }
}
