import { dayRangeText, hourText } from "@/lib/policy-text";
import { formatPrice } from "@/lib/utils";

/** Home page questions. Fees, times and quantities come from the settings (/api/site), like the policy pages. */
export function homeFaqs(site) {
  const { shipping, policies: p } = site;
  return [
    {
      question: "What is the difference between NFC and RFID?",
      answer:
        "RFID is the general name for tags that are read by radio. NFC is one type of RFID, working at 13.56 MHz over a few centimetres, and it's the type phones can read. Choose NFC when people will tap with a phone, 125 kHz or 13.56 MHz RFID cards for door access, and UHF RFID to read many items from metres away.",
    },
    {
      question: "Which NFC tag should I buy: NTAG213, NTAG215 or NTAG216?",
      answer:
        "The difference is memory: NTAG213 holds 144 bytes, NTAG215 holds 504 bytes and NTAG216 holds 888 bytes. NTAG213 is enough for a website link or a Google review page. Choose NTAG215 or NTAG216 for longer content, such as a contact card with several details.",
    },
    {
      question: "Can my phone read NFC tags?",
      answer:
        "Most likely. iPhone XS, XR and newer read NFC tags without opening an app, and iPhone 7, 8 and X can read them with an app. Most Android phones with NFC read tags too, as long as NFC is switched on in the settings.",
    },
    shipping && {
      question: "How much is shipping within Malaysia?",
      answer: `${
        shipping.westRm === shipping.eastRm
          ? `Shipping is a flat ${formatPrice(shipping.westRm)} per order anywhere in Malaysia, Sabah and Sarawak included.`
          : `Shipping is ${formatPrice(shipping.westRm)} per order to Peninsular Malaysia and ${formatPrice(shipping.eastRm)} to Sabah, Sarawak and Labuan.`
      }${shipping.freeThresholdRm != null ? ` Orders of ${formatPrice(shipping.freeThresholdRm)} or more ship free.` : ""} The exact fee is shown at checkout before you pay.`,
    },
    p && {
      question: "How fast will I receive my order?",
      answer: `Orders paid before ${hourText(p.dispatchCutoffHour)} on a working day leave Kuala Lumpur the same day. The courier then usually takes ${dayRangeText(p.deliveryWestDays)} to Peninsular Malaysia and ${dayRangeText(p.deliveryEastDays)} to Sabah, Sarawak and Labuan.`,
    },
    {
      question: "Can I get bulk pricing or a company invoice?",
      answer: `Yes. Where a product has quantity prices, they're listed on its page. For ${site.bulkQuoteMinQty} pieces or more, or for custom printing and encoding, message us on WhatsApp for a quote. If you're buying for a business, ask us and we'll issue an official invoice for your order.`,
    },
  ].filter(Boolean);
}

/** schema.org FAQPage for questions that are shown on the page; null when there are none. */
export function faqJsonLd(faqs) {
  if (!faqs?.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
  };
}
