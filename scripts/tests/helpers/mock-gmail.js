import EventEmitter from "node:events";

/**
 * Creates a mock OAuth2Client that implements Google auth and request patterns for testing.
 *
 * @param {Object} options
 * @param {Function} [options.requestHandler] - Custom request handler
 * @returns {any}
 */
export function createMockOAuthClient(options = {}) {
  const emitter = new EventEmitter();

  const client = {
    on: emitter.on.bind(emitter),
    emit: emitter.emit.bind(emitter),
    setCredentials: () => {},
    credentials: {
      access_token: "mock_initial_access_token",
      refresh_token: "mock_initial_refresh_token",
    },
    request: options.requestHandler || (async ({ url }) => {
      if (url.includes("/profile")) {
        return {
          data: {
            emailAddress: "test@example.com",
            historyId: "2000",
            messagesTotal: 100,
          },
        };
      }
      if (url.includes("/messages?")) {
        return {
          data: {
            messages: [{ id: "msg_1", threadId: "thread_1" }],
            nextPageToken: null,
          },
        };
      }
      return { data: {} };
    }),
  };

  return client;
}

/**
 * Standard email fixtures for deterministic classification and sync verification.
 */
export const EMAIL_FIXTURES = {
  // 1. Protected Fixtures
  bankStatement: {
    id: "msg_prot_bank_01",
    threadId: "thread_prot_01",
    subject: "Your Chase Bank Statement is Ready to View",
    snippet: "Your monthly bank statement for account ending in 4102 is now available.",
    sender: "Chase Alerts <no-reply@chase.com>",
    senderDomain: "chase.com",
    labels: ["INBOX", "IMPORTANT"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },
  twoFactorOtp: {
    id: "msg_prot_otp_02",
    threadId: "thread_prot_02",
    subject: "Your Google verification code is 492019",
    snippet: "Use 492019 as your one-time password (OTP). Do not share this security code.",
    sender: "Google Security <security@google.com>",
    senderDomain: "google.com",
    labels: ["INBOX"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },
  irsTaxNotice: {
    id: "msg_prot_tax_03",
    threadId: "thread_prot_03",
    subject: "IRS e-File Form W-2 and 1099 Confirmation",
    snippet: "Notice regarding your recent tax return filing and direct deposit status.",
    sender: "Internal Revenue Service <tax@irs.gov>",
    senderDomain: "irs.gov",
    labels: ["INBOX"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },
  legalSubpoena: {
    id: "msg_prot_legal_04",
    threadId: "thread_prot_04",
    subject: "Legal Agreement and Court Notice",
    snippet: "Official summons regarding arbitration hearing on October 15.",
    sender: "Legal Department <counsel@court-notices.org>",
    senderDomain: "court-notices.org",
    labels: ["INBOX"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },

  // 2. Receipt Fixtures
  stripeInvoice: {
    id: "msg_rcpt_stripe_01",
    threadId: "thread_rcpt_01",
    subject: "Invoice #INV-2026-881 from Vercel Inc.",
    snippet: "Your payment of $20.00 was received successfully. View receipt online.",
    sender: "Stripe Billing <invoices@stripe.com>",
    senderDomain: "stripe.com",
    labels: ["INBOX"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },
  amazonOrder: {
    id: "msg_rcpt_amazon_02",
    threadId: "thread_rcpt_02",
    subject: "Your Amazon.com order #112-991823 has shipped",
    snippet: "Track your package. Your purchase of Keychron Wireless Keyboard has shipped.",
    sender: "Amazon Shipping <auto-confirm@amazon.com>",
    senderDomain: "amazon.com",
    labels: ["INBOX"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },

  // 3. Newsletter Fixtures
  substackNewsletter: {
    id: "msg_news_substack_01",
    threadId: "thread_news_01",
    subject: "Pragmatic Engineer: Issue #182 - Scaling Microservices",
    snippet: "Weekly digest on systems design and architecture. Click here to unsubscribe.",
    sender: "Gergely Orosz <gergely@substack.com>",
    senderDomain: "substack.com",
    labels: ["INBOX", "UNREAD"],
    hasUnsubscribe: true,
    listUnsubscribe: "<mailto:unsub@substack.com>, <https://substack.com/unsub>",
    precedence: "bulk",
  },
  mailchimpPromo: {
    id: "msg_news_mailchimp_02",
    threadId: "thread_news_02",
    subject: "Spring Sale: 30% Off All Hardware Kits",
    snippet: "Exclusive newsletter offers inside. Unsubscribe at any time.",
    sender: "Acme Electronics <promo@campaigns.acme.com>",
    senderDomain: "campaigns.acme.com",
    labels: ["INBOX"],
    hasUnsubscribe: true,
    listUnsubscribe: "<https://mailchimp.com/unsub/xyz>",
    precedence: "list",
  },

  // 4. Personal Fixtures
  personalReply: {
    id: "msg_pers_colleague_01",
    threadId: "thread_pers_01",
    subject: "Re: Quick catch-up over coffee?",
    snippet: "Hey Sahil, tomorrow at 3pm sounds great! Looking forward to catching up.",
    sender: "Arjun Mehta <arjun.mehta@gmail.com>",
    senderDomain: "gmail.com",
    labels: ["INBOX"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },

  // 5. Ambiguous / Uncategorized Fixtures
  uncategorizedQuery: {
    id: "msg_uncat_01",
    threadId: "thread_uncat_01",
    subject: "Notes from today's discussion on product roadmap",
    snippet: "Here are the bullet points we touched upon regarding Q4 timeline and deliverables.",
    sender: "Product Ops <info@startup-workspace.io>",
    senderDomain: "startup-workspace.io",
    labels: ["INBOX"],
    hasUnsubscribe: false,
    listUnsubscribe: null,
    precedence: null,
  },
};
