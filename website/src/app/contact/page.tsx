"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { createStoreSupportConversationApi } from "@/lib/store-commerce-api";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { BRAND_INFO } from "@/lib/tokens";

export default function ContactPage() {
  const { customerToken, profile } = useStore();
  const [name, setName] = useState(profile.name || "");
  const [email, setEmail] = useState(profile.email || "");
  const [orderRef, setOrderRef] = useState("");
  const [topic, setTopic] = useState("Styling & Custom Tailoring");
  const [message, setMessage] = useState("");
  const [sentCode, setSentCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const touchedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!touchedRef.current.has("name") && profile.name) {
        setName((prev) => prev || profile.name);
      }
      if (!touchedRef.current.has("email") && profile.email) {
        setEmail((prev) => prev || profile.email);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [profile.email, profile.name]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createStoreSupportConversationApi(
        {
          customerName: name.trim(),
          customerEmail: email.trim(),
          subject: topic,
          orderNumber: orderRef.trim() || undefined,
          message: message.trim(),
          channel: "concierge_email",
        },
        customerToken,
      );
      setSentCode(created.conversationCode);
      setMessage("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to submit support enquiry.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EditorialPageShell
      eyebrow="Customer Support"
      title="Contact Us"
      subtitle="Reach our Amritsar store for styling help, custom tailoring measurements, or order enquiries."
    >
      <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {/* Store & Direct Channels */}
        <div id="showroom" className="min-w-0 space-y-4">
          <div className="rounded-lg border border-hairline bg-surface p-6 space-y-4">
            <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">Amritsar Flagship Showroom</h2>

            <div className="flex items-start gap-3 text-sm">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
              <div>
                <p className="font-semibold text-ink">Address</p>
                <p className="text-xs text-ink-secondary">{BRAND_INFO.address}</p>
                <div className="mt-1 flex flex-wrap gap-3">
                  <a
                    href={BRAND_INFO.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block text-xs font-semibold text-gold underline underline-offset-4"
                  >
                    Open in Google Maps →
                  </a>
                  <a
                    href={BRAND_INFO.googleBusinessUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block text-xs font-semibold text-ink underline underline-offset-4 hover:text-gold"
                  >
                    Google Ratings &amp; Reviews →
                  </a>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
              <div>
                <p className="font-semibold text-ink">Hours</p>
                <p className="text-xs text-ink-secondary">{BRAND_INFO.hoursWeekday}</p>
                <p className="text-xs text-ink-secondary">{BRAND_INFO.hoursSunday}</p>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
              <div>
                <p className="font-semibold text-ink">Phone &amp; WhatsApp</p>
                <a href={BRAND_INFO.phoneHref} className="text-xs text-ink-secondary hover:text-ink">
                  {BRAND_INFO.phoneDisplay}
                </a>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
              <div>
                <p className="font-semibold text-ink">Client Support Email</p>
                <a href={`mailto:${BRAND_INFO.email}`} className="text-xs text-ink-secondary hover:text-ink">
                  {BRAND_INFO.email}
                </a>
              </div>
            </div>

            <a
              href={BRAND_INFO.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
            >
              <MessageCircle className="h-4 w-4" />
              Message on WhatsApp
            </a>
          </div>
        </div>

        {/* Concierge Message Form */}
        <div className="min-w-0 rounded-lg border border-hairline bg-surface p-5 sm:p-6">
          <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">Send an Enquiry</h2>
          <p className="mt-1 text-xs text-ink-secondary">
            Messages route directly to our Amritsar client concierge inbox; staff replies arrive via Email.
          </p>

          {error && (
            <div role="alert" className="mt-4 rounded-lg bg-garnet/10 px-4 py-2.5 text-xs text-garnet">
              {error}
            </div>
          )}

          {sentCode ? (
            <div className="mt-6 rounded-lg border border-emerald/30 bg-emerald/10 p-6 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald" />
              <p className="mt-2 font-sans text-xl font-semibold tracking-tight text-ink">
                Enquiry Logged ({sentCode})
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Thank you, {name}. Our concierge team will respond directly to <strong>{email}</strong>.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSentCode(null);
                  setMessage("");
                }}
                className="mt-4 rounded-md bg-obsidian px-5 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
              >
                Send Another Note
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
              <div>
                <label htmlFor="c-name" className="block text-xs font-semibold text-ink">Full Name *</label>
                <input
                  id="c-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    touchedRef.current.add("name");
                    setName(e.target.value);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="c-email" className="block text-xs font-semibold text-ink">Email *</label>
                  <input
                    id="c-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      touchedRef.current.add("email");
                      setEmail(e.target.value);
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="c-order" className="block text-xs font-semibold text-ink">Order Reference (Optional)</label>
                  <input
                    id="c-order"
                    type="text"
                    value={orderRef}
                    onChange={(e) => setOrderRef(e.target.value)}
                    placeholder="THOL-2026-..."
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base uppercase text-ink sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="c-topic" className="block text-xs font-semibold text-ink">Topic</label>
                <select
                  id="c-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                >
                  <option>Styling &amp; Custom Tailoring</option>
                  <option>Bridal Appointment (Amritsar / Virtual)</option>
                  <option>Order Status &amp; Dispatch</option>
                  <option>Return &amp; Exchange Assistance</option>
                </select>
              </div>

              <div>
                <label htmlFor="c-msg" className="block text-xs font-semibold text-ink">Message *</label>
                <textarea
                  id="c-msg"
                  rows={4}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="mt-1 w-full rounded-md border border-hairline bg-canvas p-3.5 text-base text-ink sm:text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] w-full rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
              >
                {submitting ? "Sending..." : "Submit Enquiry"}
              </button>
            </form>
          )}
        </div>
      </div>
    </EditorialPageShell>
  );
}

