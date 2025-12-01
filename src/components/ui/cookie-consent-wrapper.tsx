"use client";

import { CookieConsent } from "@/components/ui/cookie-consent";

export function CookieConsentWrapper() {
  return (
    <CookieConsent
      onAccept={() => {
        // Enable analytics, tracking, etc.
        console.log("Cookies accepted");
      }}
      onDecline={() => {
        // Disable non-essential cookies
        console.log("Cookies declined");
      }}
    />
  );
}