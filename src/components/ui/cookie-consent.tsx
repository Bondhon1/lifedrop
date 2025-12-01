import Link from "next/link";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { X, Cookie } from "lucide-react";

interface CookieConsentProps {
  onAccept: () => void;
  onDecline: () => void;
}

export function CookieConsent({ onAccept, onDecline }: CookieConsentProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    // Check if user has already made a choice
    const consent = localStorage.getItem("cookie-consent");
    if (!consent) {
      setIsVisible(true);
    }
  }, []);

  const handleAccept = () => {
    localStorage.setItem("cookie-consent", "accepted");
    setIsVisible(false);
    onAccept();
  };

  const handleDecline = () => {
    localStorage.setItem("cookie-consent", "declined");
    setIsVisible(false);
    onDecline();
  };

  if (!isVisible) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 px-4">
      <div className="pointer-events-auto relative mx-auto max-w-2xl rounded-2xl border border-white/20 bg-white/90 p-5 shadow-2xl backdrop-blur-md dark:border-white/10 dark:bg-[var(--color-bg-elevated)]/95">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-6">
          <div className="flex w-full items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-surface-primary-soft)] text-[var(--color-text-danger)]">
              <Cookie className="h-5 w-5" />
            </div>
            <div className="space-y-2 text-sm">
              <div>
                <p className="text-base font-semibold text-foreground">We respect your privacy</p>
                <p className="text-sm text-muted-foreground">
                  Cookies help us keep Lifedrop secure, remember your preferences, and improve performance. You can update your consent anytime in our {" "}
                  <Link
                    href="/privacy"
                    className="font-semibold text-[var(--color-text-danger)] underline-offset-2 hover:underline"
                  >
                    privacy policy
                  </Link>
                  .
                </p>
              </div>
              <ul className="text-xs text-muted-foreground">
                <li>• Secure sessions & account protection</li>
                <li>• Performance analytics without resale</li>
              </ul>
            </div>
          </div>
          <div className="flex flex-col gap-2 md:w-60">
            <Button onClick={handleAccept} className="w-full font-semibold">
              Accept recommended
            </Button>
            <Button variant="outline" onClick={handleDecline} className="w-full">
              Decline optional cookies
            </Button>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close cookie banner"
          onClick={handleDecline}
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full border border-transparent text-muted-foreground transition hover:border-[var(--color-border-primary)] hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}