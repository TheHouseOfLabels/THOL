import { formatMoneyMinor, stripCrLf, type EmailTemplateKey } from "@thol/contracts";

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "CLP", "ISK"]);
const THREE_DECIMAL_CURRENCIES = new Set(["KWD", "BHD", "OMR", "JOD", "TND"]);

function resolveMinorUnit(currencyCode: string, explicit: unknown): number {
  if (
    typeof explicit === "number" &&
    Number.isInteger(explicit) &&
    explicit >= 0 &&
    explicit <= 3
  ) {
    return explicit;
  }
  const cc = currencyCode.trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(cc)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(cc)) return 3;
  return 2;
}

function esc(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatEmailMoney(
  minor: unknown,
  vars: Record<string, unknown>,
): string {
  const num = typeof minor === "number" ? minor : Number(minor ?? 0);
  const currency =
    typeof vars.currencyCode === "string" && vars.currencyCode.trim()
      ? vars.currencyCode.trim().toUpperCase()
      : "INR";
  const locale =
    typeof vars.locale === "string" && vars.locale.trim()
      ? vars.locale.trim()
      : currency === "INR"
        ? "en-IN"
        : "en-US";
  const minorUnit = resolveMinorUnit(currency, vars.currencyMinorUnit);
  if (!Number.isFinite(num)) {
    return formatMoneyMinor(0, currency, locale, minorUnit);
  }
  return formatMoneyMinor(num, currency, locale, minorUnit);
}

function safeHttpsHref(url: unknown): string | null {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    if (
      parsed.protocol === "https:" &&
      parsed.hostname &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export interface RenderedEmailContent {
  subject: string;
  html: string;
  text: string;
}

function wrapLayout(params: {
  eyebrow: string;
  heading: string;
  recipientName?: string | null;
  bodyHtml: string;
  ctaLabel?: string;
  ctaHref?: string | null;
  footerNote?: string;
  storefrontBaseUrl: string;
}): string {
  const greeting = params.recipientName
    ? `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#161412;">Dear ${esc(params.recipientName)},</p>`
    : `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#161412;">Greetings from The House Of Labels,</p>`;

  const safeHref = params.ctaHref ? safeHttpsHref(params.ctaHref) : null;
  // Allow localhost storefront URL only outside production
  const allowLocalhostHttp = process.env.NODE_ENV !== "production";
  const resolvedHref =
    safeHref ??
    (allowLocalhostHttp &&
    typeof params.ctaHref === "string" &&
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(params.ctaHref)
      ? params.ctaHref
      : null);

  const footerDisplayUrl =
    safeHttpsHref(params.storefrontBaseUrl)?.replace(/\/+$/, "") ??
    (allowLocalhostHttp ? params.storefrontBaseUrl : "The House Of Labels");

  const ctaBlock =
    params.ctaLabel && resolvedHref
      ? `<div style="margin:26px 0 8px;">
          <a href="${esc(resolvedHref)}" target="_blank" rel="noopener noreferrer"
             style="display:inline-block;background-color:#12100E;color:#FAF7F2;text-decoration:none;padding:13px 28px;border-radius:9999px;font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">
            ${esc(params.ctaLabel)}
          </a>
        </div>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#FAF7F2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#161412;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF7F2;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E5DDD2;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#12100E;padding:24px 28px;text-align:center;">
              <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:22px;letter-spacing:0.18em;color:#FAF7F2;font-weight:400;">THE HOUSE OF LABELS</p>
              <p style="margin:6px 0 0;font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#B68B46;">Style Talks, Fashion Walks</p>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px;">
              <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.2em;text-transform:uppercase;color:#B68B46;">${esc(params.eyebrow)}</p>
              <h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:400;line-height:1.25;color:#161412;">${esc(params.heading)}</h1>
              ${greeting}
              ${params.bodyHtml}
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="background-color:#F2EBE1;padding:20px 28px;border-top:1px solid #E5DDD2;font-size:12px;line-height:1.6;color:#575049;">
              <p style="margin:0 0 6px;">${esc(
                params.footerNote ??
                  "This is a transactional service email regarding your order or account at The House Of Labels.",
              )}</p>
              <p style="margin:0;color:#787067;">The House Of Labels · Amritsar Atelier · ${esc(footerDisplayUrl)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderTransactionalEmail(
  templateKey: EmailTemplateKey,
  vars: Record<string, unknown>,
  storefrontBaseUrl: string,
): RenderedEmailContent {
  const rendered = renderTransactionalEmailInner(
    templateKey,
    vars,
    storefrontBaseUrl,
  );
  return {
    ...rendered,
    subject: stripCrLf(rendered.subject),
  };
}

function renderTransactionalEmailInner(
  templateKey: EmailTemplateKey,
  vars: Record<string, unknown>,
  storefrontBaseUrl: string,
): RenderedEmailContent {
  const cleanStoreUrl = storefrontBaseUrl.replace(/\/+$/, "");
  const name = typeof vars.customerName === "string" ? vars.customerName : null;
  const orderNumber =
    typeof vars.orderNumber === "string" ? vars.orderNumber : "";
  const courierCompany =
    typeof vars.courierCompanyName === "string" ? vars.courierCompanyName : "";
  const trackingNumber =
    typeof vars.trackingNumber === "string" ? vars.trackingNumber : "";
  const trackingUrl = safeHttpsHref(vars.trackingUrl);
  const dispatchDate =
    typeof vars.dispatchDate === "string" && vars.dispatchDate.trim()
      ? vars.dispatchDate.trim()
      : null;
  const estimatedDeliveryDate =
    typeof vars.estimatedDeliveryDate === "string" &&
    vars.estimatedDeliveryDate.trim()
      ? vars.estimatedDeliveryDate.trim()
      : null;
  const trackPageUrl = orderNumber
    ? `${cleanStoreUrl}/track-order?ref=${encodeURIComponent(orderNumber)}`
    : `${cleanStoreUrl}/account`;

  switch (templateKey) {
    case "welcome_registered": {
      const subject = "Welcome to The House Of Labels";
      const html = wrapLayout({
        eyebrow: "Atelier Membership",
        heading: "Welcome to The House Of Labels",
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Your customer account is ready. Save delivery addresses, curate bridal and festive wishlist pieces, and inspect insured shipment milestones from your account dashboard.
        </p>`,
        ctaLabel: "Visit Your Account",
        ctaHref: `${cleanStoreUrl}/account`,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Welcome to The House Of Labels. Visit your account at ${cleanStoreUrl}/account`,
      };
    }

    case "order_placed": {
      const total = formatEmailMoney(vars.totalPayablePaise, vars);
      const subject = `Order Received — ${orderNumber}`;
      const html = wrapLayout({
        eyebrow: "Order Confirmation",
        heading: `Order ${orderNumber} Received`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          We have received your order <strong>${esc(orderNumber)}</strong> totalling <strong>${esc(total)}</strong> (${esc(vars.paymentMethod ?? "Online")}).
        </p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#787067;">
          You will receive email updates as our atelier processes, packs, and dispatches your pieces.
        </p>`,
        ctaLabel: "View Order Status",
        ctaHref: trackPageUrl,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Order ${orderNumber} received (${total}). View status: ${trackPageUrl}`,
      };
    }

    case "payment_successful": {
      const total = formatEmailMoney(vars.totalPayablePaise, vars);
      const subject = `Payment Confirmed — ${orderNumber}`;
      const html = wrapLayout({
        eyebrow: "Payment Confirmed",
        heading: `Payment Verified for ${orderNumber}`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Your payment of <strong>${esc(total)}</strong> has been confirmed for order <strong>${esc(orderNumber)}</strong>. Our atelier team is now preparing your garments for finishing and quality checks.
        </p>`,
        ctaLabel: "View Order Details",
        ctaHref: trackPageUrl,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Payment of ${total} confirmed for order ${orderNumber}. ${trackPageUrl}`,
      };
    }

    case "cod_order_confirmed": {
      const total = formatEmailMoney(vars.totalPayablePaise, vars);
      const subject = `Cash on Delivery Confirmed — ${orderNumber}`;
      const html = wrapLayout({
        eyebrow: "COD Confirmation",
        heading: `COD Order ${orderNumber} Confirmed`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Your Cash on Delivery order <strong>${esc(orderNumber)}</strong> for <strong>${esc(total)}</strong> is confirmed. Payable upon delivery to the courier representative.
        </p>`,
        ctaLabel: "View Order Status",
        ctaHref: trackPageUrl,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `COD order ${orderNumber} (${total}) confirmed. Track status: ${trackPageUrl}`,
      };
    }

    case "order_processing": {
      const subject = `Order ${orderNumber} Is Being Prepared`;
      const html = wrapLayout({
        eyebrow: "Atelier Fulfilment",
        heading: `Preparing Order ${orderNumber}`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Your garments for order <strong>${esc(orderNumber)}</strong> are undergoing atelier inspection, steam finishing, and tailoring verification.
        </p>`,
        ctaLabel: "View Order Progress",
        ctaHref: trackPageUrl,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Your order ${orderNumber} is currently in atelier processing. ${trackPageUrl}`,
      };
    }

    case "order_packed": {
      const subject = `Order ${orderNumber} Is Packed & Ready for Dispatch`;
      const html = wrapLayout({
        eyebrow: "Ready For Dispatch",
        heading: `Order ${orderNumber} Packed`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Your pieces in order <strong>${esc(orderNumber)}</strong> have passed final atelier quality inspection and are packed for courier handover. Once dispatched, we will email your tracking link.
        </p>`,
        ctaLabel: "View Order Details",
        ctaHref: trackPageUrl,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Order ${orderNumber} is packed and ready for dispatch. ${trackPageUrl}`,
      };
    }

    case "order_shipped":
    case "courier_tracking_info":
    case "shipment_tracking_updated": {
      const isUpdate = templateKey === "shipment_tracking_updated";
      const subject = isUpdate
        ? `Updated Courier Tracking — Order ${orderNumber}`
        : `Order Shipped — Track ${orderNumber}`;
      const heading = isUpdate
        ? `Updated Tracking Details for ${orderNumber}`
        : `Your Order ${orderNumber} Has Shipped`;

      const estimateRow = estimatedDeliveryDate
        ? `<tr><td style="padding:6px 0;color:#787067;width:170px;">Estimated Delivery</td><td style="padding:6px 0;font-weight:600;color:#161412;">${esc(estimatedDeliveryDate)}</td></tr>`
        : "";
      const dispatchRow = dispatchDate
        ? `<tr><td style="padding:6px 0;color:#787067;width:170px;">Dispatch Date</td><td style="padding:6px 0;font-weight:600;color:#161412;">${esc(dispatchDate)}</td></tr>`
        : "";

      const html = wrapLayout({
        eyebrow: isUpdate ? "Tracking Update" : "Shipment Dispatched",
        heading,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#575049;">
          ${
            isUpdate
              ? `Courier tracking information for order <strong>${esc(orderNumber)}</strong> has been updated by our dispatch team.`
              : `Your order <strong>${esc(orderNumber)}</strong> has been dispatched with our courier partner.`
          }
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF7F2;border:1px solid #E5DDD2;border-radius:12px;padding:16px;font-size:13px;">
          <tr><td style="padding:6px 0;color:#787067;width:170px;">Order Number</td><td style="padding:6px 0;font-weight:700;color:#161412;">${esc(orderNumber)}</td></tr>
          <tr><td style="padding:6px 0;color:#787067;width:170px;">Courier Company</td><td style="padding:6px 0;font-weight:600;color:#161412;">${esc(courierCompany)}</td></tr>
          <tr><td style="padding:6px 0;color:#787067;width:170px;">Tracking / AWB ID</td><td style="padding:6px 0;font-family:monospace;font-weight:700;color:#161412;">${esc(trackingNumber)}</td></tr>
          ${dispatchRow}
          ${estimateRow}
        </table>`,
        ctaLabel: trackingUrl ? "TRACK YOUR ORDER" : "View Order Status",
        ctaHref: trackingUrl ?? trackPageUrl,
        storefrontBaseUrl: cleanStoreUrl,
      });

      const textParts = [
        `${heading}`,
        `Order Number: ${orderNumber}`,
        `Courier Company: ${courierCompany}`,
        `Tracking / AWB ID: ${trackingNumber}`,
      ];
      if (dispatchDate) textParts.push(`Dispatch Date: ${dispatchDate}`);
      if (estimatedDeliveryDate) {
        textParts.push(`Estimated Delivery: ${estimatedDeliveryDate}`);
      }
      if (trackingUrl) textParts.push(`TRACK YOUR ORDER: ${trackingUrl}`);
      return { subject, html, text: textParts.join("\n") };
    }

    case "order_delivered": {
      const subject = `Order Delivered — ${orderNumber}`;
      const html = wrapLayout({
        eyebrow: "Delivery Completed",
        heading: `Order ${orderNumber} Delivered`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Your shipment for order <strong>${esc(orderNumber)}</strong>${courierCompany ? ` via ${esc(courierCompany)}` : ""} has been marked as delivered.
        </p>`,
        ctaLabel: "View Order Summary",
        ctaHref: trackPageUrl,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Order ${orderNumber} has been delivered. Summary: ${trackPageUrl}`,
      };
    }

    case "order_cancelled": {
      const subject = `Order Cancelled — ${orderNumber}`;
      const reason =
        typeof vars.reason === "string" && vars.reason.trim()
          ? vars.reason.trim()
          : "Order cancelled prior to dispatch";
      const html = wrapLayout({
        eyebrow: "Order Update",
        heading: `Order ${orderNumber} Cancelled`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Order <strong>${esc(orderNumber)}</strong> has been cancelled. Reason recorded: <em>${esc(reason)}</em>. If you completed an online payment, any eligible refund will be processed automatically or by our finance desk.
        </p>`,
        ctaLabel: "View Your Orders",
        ctaHref: `${cleanStoreUrl}/account`,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Order ${orderNumber} was cancelled (${reason}). ${cleanStoreUrl}/account`,
      };
    }

    case "refund_initiated":
    case "refund_completed": {
      const completed = templateKey === "refund_completed";
      const refundRef =
        typeof vars.refundRef === "string" ? vars.refundRef : "";
      const amt = formatEmailMoney(vars.amountPaise, vars);
      const subject = completed
        ? `Refund Completed (${amt}) — ${orderNumber}`
        : `Refund Initiated (${amt}) — ${orderNumber}`;
      const html = wrapLayout({
        eyebrow: completed ? "Refund Settled" : "Refund Initiated",
        heading: completed
          ? `Refund Completed for ${orderNumber}`
          : `Refund Initiated for ${orderNumber}`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          ${
            completed
              ? `Your refund <strong>${esc(refundRef)}</strong> of <strong>${esc(amt)}</strong> for order <strong>${esc(orderNumber)}</strong> has completed settlement to your original payment method.`
              : `A refund <strong>${esc(refundRef)}</strong> of <strong>${esc(amt)}</strong> for order <strong>${esc(orderNumber)}</strong> has been initiated.`
          }
        </p>`,
        ctaLabel: "View Account Orders",
        ctaHref: `${cleanStoreUrl}/account`,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `${subject} (${refundRef}). ${cleanStoreUrl}/account`,
      };
    }

    case "return_request_received": {
      const returnCode =
        typeof vars.returnCode === "string" ? vars.returnCode : "";
      const subject = `Return Request Received — ${returnCode}`;
      const html = wrapLayout({
        eyebrow: "Return & Exchange Desk",
        heading: `Request ${returnCode} Received`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          We have logged your ${esc(vars.requestType ?? "return")} request <strong>${esc(returnCode)}</strong> for order <strong>${esc(orderNumber)}</strong> (${esc(vars.productName ?? "Garment")}). Our team will review eligibility and follow up by email.
        </p>`,
        ctaLabel: "View Return Status",
        ctaHref: `${cleanStoreUrl}/account`,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Return request ${returnCode} received for order ${orderNumber}. ${cleanStoreUrl}/account`,
      };
    }

    case "return_decision": {
      const returnCode =
        typeof vars.returnCode === "string" ? vars.returnCode : "";
      const decision =
        vars.approved === true ? "Approved" : "Rejected";
      const customerNote =
        typeof vars.customerNote === "string" && vars.customerNote.trim()
          ? vars.customerNote.trim()
          : null;
      const reverseUrl = safeHttpsHref(vars.reverseTrackingUrl);
      const subject = `Return Request ${decision} — ${returnCode}`;
      const html = wrapLayout({
        eyebrow: "Return Review Update",
        heading: `Return ${returnCode}: ${decision}`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          Your return request <strong>${esc(returnCode)}</strong> for order <strong>${esc(orderNumber)}</strong> has been marked <strong>${esc(decision)}</strong>.
        </p>
        ${
          customerNote
            ? `<p style="margin:0 0 12px;font-size:13px;color:#575049;">${esc(customerNote)}</p>`
            : ""
        }
        ${
          vars.reverseCourierName && vars.reverseTrackingNumber
            ? `<p style="margin:0;font-size:13px;color:#161412;">Reverse Courier: <strong>${esc(vars.reverseCourierName)}</strong> · AWB <code>${esc(vars.reverseTrackingNumber)}</code></p>`
            : ""
        }`,
        ctaLabel: reverseUrl ? "Track Reverse Shipment" : "View Return Status",
        ctaHref: reverseUrl ?? `${cleanStoreUrl}/account`,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Return ${returnCode} (${orderNumber}) ${decision}. ${reverseUrl ?? `${cleanStoreUrl}/account`}`,
      };
    }

    case "account_security": {
      const subject =
        typeof vars.subject === "string" && vars.subject.trim()
          ? vars.subject.trim()
          : "Account Security Notice — The House Of Labels";
      const detail =
        typeof vars.message === "string" && vars.message.trim()
          ? vars.message.trim()
          : "A password recovery or account verification request was initiated for your account.";
      const html = wrapLayout({
        eyebrow: "Account Security",
        heading: "Account Security Notice",
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">${esc(detail)}</p>`,
        ctaLabel: "Sign In Safely",
        ctaHref: `${cleanStoreUrl}/login`,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `${detail} Sign in: ${cleanStoreUrl}/login`,
      };
    }

    case "support_reply": {
      const conversationCode =
        typeof vars.conversationCode === "string" ? vars.conversationCode : "";
      const convSubject =
        typeof vars.conversationSubject === "string"
          ? vars.conversationSubject
          : "Concierge Enquiry";
      const replyBody =
        typeof vars.replyBody === "string" ? vars.replyBody : "";
      const subject = `Concierge Reply [${conversationCode}] — ${convSubject}`;
      const html = wrapLayout({
        eyebrow: "Client Concierge",
        heading: `New Reply on ${conversationCode}`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 12px;font-size:13px;color:#787067;">Subject: <strong>${esc(convSubject)}</strong></p>
        <div style="background-color:#FAF7F2;border-left:3px solid #B68B46;padding:14px 16px;border-radius:8px;font-size:14px;line-height:1.6;color:#161412;">
          ${esc(replyBody)}
        </div>`,
        ctaLabel: "View Conversation",
        ctaHref: `${cleanStoreUrl}/account`,
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `Reply on ${conversationCode} (${convSubject}):\n${replyBody}\nView: ${cleanStoreUrl}/account`,
      };
    }

    case "back_in_stock": {
      const productName =
        typeof vars.productName === "string" && vars.productName.trim()
          ? vars.productName.trim()
          : "your requested ensemble";
      const productSlug =
        typeof vars.productSlug === "string" ? vars.productSlug.trim() : "";
      const size = typeof vars.size === "string" ? vars.size.trim() : "";
      const colourName =
        typeof vars.colourName === "string" ? vars.colourName.trim() : "";
      const sku = typeof vars.sku === "string" ? vars.sku.trim() : "";
      const variantLabel = [size, colourName].filter(Boolean).join(" · ");
      const pdpUrl = productSlug
        ? `${cleanStoreUrl}/products/${encodeURIComponent(productSlug)}`
        : `${cleanStoreUrl}/collections`;
      const subject = `Back in Stock — ${productName}`;
      const html = wrapLayout({
        eyebrow: "Atelier Restock Notice",
        heading: `${productName} Is Available`,
        recipientName: name,
        bodyHtml: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#575049;">
          The piece you requested${variantLabel ? ` (<strong>${esc(variantLabel)}</strong>)` : ""} is now verified and available to order from The House Of Labels${sku ? ` · SKU <strong>${esc(sku)}</strong>` : ""}.
        </p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#787067;">
          Availability is limited and updated in real time as orders are placed.
        </p>`,
        ctaLabel: "View Piece",
        ctaHref: pdpUrl,
        footerNote:
          "You received this one-time alert because you asked to be notified when this item returned to stock.",
        storefrontBaseUrl: cleanStoreUrl,
      });
      return {
        subject,
        html,
        text: `${productName}${variantLabel ? ` (${variantLabel})` : ""} is back in stock at The House Of Labels. View it here: ${pdpUrl}`,
      };
    }
  }
}

