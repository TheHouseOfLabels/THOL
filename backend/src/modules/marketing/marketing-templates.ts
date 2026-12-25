import { isSafeCtaUrl, isSafeMediaUrl, stripCrLf } from "@thol/contracts";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeUnsubscribeUrl(value: string): boolean {
  const v = value.trim();
  if (!v || v.includes("\\") || /[\u0000-\u001f\u007f]/.test(v)) return false;
  if (isSafeCtaUrl(v)) return true;
  if (process.env.NODE_ENV === "production") return false;
  try {
    const parsed = new URL(v);
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export interface CampaignTemplateInput {
  subject: string;
  previewText?: string | null;
  headline: string;
  bodyText: string;
  heroImageUrl?: string | null;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  recipientName?: string | null;
  storefrontBaseUrl: string;
  unsubscribeUrl: string;
}

export function renderMarketingCampaignEmail(input: CampaignTemplateInput): {
  subject: string;
  html: string;
  text: string;
} {
  const safeBase = input.storefrontBaseUrl.replace(/\/+$/, "");
  const rawHero = input.heroImageUrl?.trim() ?? "";
  const resolvedHero =
    rawHero && isSafeMediaUrl(rawHero)
      ? rawHero.startsWith("/") && !rawHero.startsWith("//")
        ? `${safeBase}${rawHero}`
        : rawHero
      : null;
  const rawCta = input.ctaUrl?.trim() ?? "";
  const resolvedCta =
    rawCta && isSafeCtaUrl(rawCta)
      ? rawCta.startsWith("/") && !rawCta.startsWith("//")
        ? `${safeBase}${rawCta}`
        : rawCta
      : null;
  const safeUnsubscribeUrl = isSafeUnsubscribeUrl(input.unsubscribeUrl)
    ? input.unsubscribeUrl.trim()
    : `${safeBase}/account?tab=preferences`;

  const greeting = input.recipientName?.trim()
    ? `Dear ${escapeHtml(input.recipientName.trim())},`
    : "Dear Patron,";

  const paragraphs = input.bodyText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#2E2924;">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`,
    )
    .join("");

  const previewHtml = input.previewText
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.previewText)}</div>`
    : "";

  const heroHtml = resolvedHero
    ? `<img src="${escapeHtml(resolvedHero)}" alt="${escapeHtml(input.headline)}" style="display:block;width:100%;max-height:360px;object-fit:cover;border-bottom:1px solid #EAE2D5;" />`
    : "";

  const ctaHtml =
    resolvedCta && input.ctaLabel
      ? `<div style="margin:26px 0 10px;"><a href="${escapeHtml(resolvedCta)}" style="display:inline-block;background:#1A1715;color:#FAF7F2;text-decoration:none;padding:12px 28px;border-radius:999px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;font-weight:600;">${escapeHtml(input.ctaLabel)}</a></div>`
      : "";

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#F6F1E9;font-family:Georgia,'Times New Roman',serif;">
  ${previewHtml}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F6F1E9;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid #E8DFD1;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background:#1A1715;padding:22px 28px;text-align:center;">
              <span style="color:#E7CFA0;font-size:16px;letter-spacing:0.24em;text-transform:uppercase;font-weight:600;">THE HOUSE OF LABELS</span>
            </td>
          </tr>
          <tr><td>${heroHtml}</td></tr>
          <tr>
            <td style="padding:32px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
              <h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;font-weight:400;color:#1A1715;">${escapeHtml(input.headline)}</h1>
              <p style="margin:0 0 16px;font-size:15px;color:#2E2924;">${greeting}</p>
              ${paragraphs}
              ${ctaHtml}
            </td>
          </tr>
          <tr>
            <td style="background:#FAF7F2;border-top:1px solid #EAE2D5;padding:18px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:11px;line-height:1.6;color:#7A6F63;text-align:center;">
              <p style="margin:0 0 6px;">You are receiving this email because you explicitly subscribed to promotional updates from The House Of Labels.</p>
              <p style="margin:0;"><a href="${escapeHtml(safeUnsubscribeUrl)}" style="color:#6E572C;text-decoration:underline;">Unsubscribe from promotional emails</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    "THE HOUSE OF LABELS",
    "",
    input.headline,
    "",
    input.recipientName?.trim()
      ? `Dear ${input.recipientName.trim()},`
      : "Dear Patron,",
    "",
    input.bodyText,
    resolvedCta && input.ctaLabel ? `\n${input.ctaLabel}: ${resolvedCta}` : "",
    "",
    "---",
    `Unsubscribe from promotional emails: ${safeUnsubscribeUrl}`,
  ].join("\n");

  return {
    subject: stripCrLf(input.subject),
    html,
    text,
  };
}

