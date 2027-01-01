import { Boxes, Building2, MessageCircle, PencilLine, Send } from "lucide-react";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trackBulkFormLead, trackWhatsappLead } from "@/lib/analytics";
import { usePageMeta, useSiteInfo, whatsappLink } from "@/lib/site";
import { BusinessDetails } from "@/pages/PolicyPages";

const BULK_TOPIC = "Bulk / business quote";
const TOPICS = ["Product question", BULK_TOPIC, "Order help", "Something else"];

/** /contact?topic=bulk&product=<name> (the product pages' "Send bulk enquiry" link) opens with these filled in. */
function startingForm(params) {
  const form = { name: "", company: "", topic: TOPICS[0], message: "" };
  if (params.get("topic") !== "bulk") return form;
  const product = params.get("product")?.trim().slice(0, 200);
  return { ...form, topic: BULK_TOPIC, message: product ? `Hi WYR Technology, I'd like to enquire about a bulk / business order for ${product}.` : "" };
}

export function ContactPage() {
  usePageMeta("Contact us: WhatsApp, phone & email · WYR Technology", "Questions about NFC tags, RFID cards or bulk orders? Contact WYR Technology by WhatsApp or email.");
  const site = useSiteInfo();
  const [params] = useSearchParams();
  const [form, setForm] = useState(() => startingForm(params));
  const formRef = useRef(null);
  const nameRef = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const chat = whatsappLink(site.whatsappNumber, "Hi WYR Technology, I have a question.");
  const bulkChat = whatsappLink(site.whatsappNumber, "Hi WYR Technology, I'm enquiring about a bulk / business order. Could we discuss quantity and availability?");

  function openBulkForm(e) {
    e.preventDefault(); // The link's #enquiry still works before the page's script has loaded.
    setForm((f) => ({ ...f, topic: BULK_TOPIC }));
    formRef.current?.scrollIntoView({ block: "center" });
    nameRef.current?.focus({ preventScroll: true });
  }

  function onSubmit(e) {
    e.preventDefault();
    const lines = [
      `Hi WYR Technology, I'm ${form.name.trim()}${form.company.trim() ? ` from ${form.company.trim()}` : ""}.`,
      `Topic: ${form.topic}`,
      "",
      form.message.trim(),
    ];
    const url = whatsappLink(site.whatsappNumber, lines.join("\n"));
    if (!url) return;
    // Not a link, so the click listener in Layout doesn't see it.
    if (form.topic === BULK_TOPIC) trackBulkFormLead();
    else trackWhatsappLead();
    window.open(url, "_blank", "noopener");
  }

  const fieldClass =
    "border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm";

  return (
    <>
      <section className="bg-brand-navy relative overflow-hidden text-white">
        <div className="bg-brand-orange/30 absolute -top-20 right-0 size-72 rounded-full blur-3xl" />
        <div className="relative mx-auto max-w-6xl px-4 py-16 md:py-20">
          <p className="text-brand-orange text-xs font-semibold tracking-[0.14em] uppercase">Contact us</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-extrabold tracking-tight sm:text-5xl">We're happy to help</h1>
          <p className="mt-5 max-w-xl text-lg text-slate-300">Questions about a chip, a bulk order or an existing order? Call, email or WhatsApp us. WhatsApp is the fastest.</p>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-8 px-4 pt-12 lg:grid-cols-5">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <ContactCard icon={Boxes} title="Bulk & business orders" highlight>
            <p>Ordering for an office, event, project or reseller? Message us directly for stock availability, formal quotations and custom encoding.</p>
            <div className="mt-4 flex flex-wrap gap-2" data-testid="contact-bulk">
              {bulkChat && (
                <a
                  href={bulkChat}
                  target="_blank"
                  rel="noreferrer"
                  data-lead-method="bulk_whatsapp" // read by lib/analytics.js
                  className="bg-brand-orange hover:bg-brand-orange-deep inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors"
                >
                  <MessageCircle className="size-4" /> WhatsApp about a bulk order
                </a>
              )}
              <a href="#enquiry" onClick={openBulkForm} className="text-foreground hover:bg-accent bg-background inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors">
                <PencilLine className="size-4" /> Fill in the enquiry form
              </a>
            </div>
          </ContactCard>
          <ContactCard icon={MessageCircle} title="WhatsApp">
            <p>Chat with us for product advice, quotes and order help.</p>
            {chat ? (
              <a href={chat} target="_blank" rel="noreferrer" className="bg-brand-orange hover:bg-brand-orange-deep mt-4 inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors">
                <MessageCircle className="size-4" /> Start a chat
              </a>
            ) : (
              <p className="mt-2 text-xs">Number coming soon.</p>
            )}
          </ContactCard>
          {site.business && (
            <ContactCard icon={Building2} title="Phone, email and address">
              <BusinessDetails className="text-foreground" />
            </ContactCard>
          )}
        </div>

        <div id="enquiry" ref={formRef} className="bg-card scroll-mt-20 self-start rounded-2xl border p-6 sm:p-8 lg:col-span-3">
          <h2 className="text-xl font-bold">Send us a message</h2>
          <p className="text-muted-foreground mt-1 text-sm">This opens WhatsApp with your message filled in, ready to send.</p>
          <form onSubmit={onSubmit} className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Your name
              <Input ref={nameRef} required value={form.name} onChange={set("name")} autoComplete="name" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>
                Company <span className="text-muted-foreground text-xs font-normal">(optional)</span>
              </span>
              <Input value={form.company} onChange={set("company")} autoComplete="organization" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
              What's it about?
              <select value={form.topic} onChange={set("topic")} className={`${fieldClass} h-9`}>
                {TOPICS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
              Message
              <textarea
                required
                rows={6}
                value={form.message}
                onChange={set("message")}
                placeholder="e.g. 500 pcs NTAG215 round stickers, 25mm, encoded with our website link"
                className={`${fieldClass} py-2`}
              />
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" size="lg" disabled={!site.whatsappNumber} className="bg-brand-orange hover:bg-brand-orange-deep w-full sm:w-auto">
                <Send /> Send via WhatsApp
              </Button>
            </div>
          </form>
        </div>
      </section>
    </>
  );
}

function ContactCard({ icon: Icon, title, highlight, children }) {
  return (
    <div className={highlight ? "border-brand-orange/40 bg-brand-orange/5 rounded-2xl border p-6" : "bg-card rounded-2xl border p-6"}>
      <div className="flex items-center gap-3">
        <span className="bg-primary/10 text-primary grid size-10 place-items-center rounded-lg">
          <Icon className="size-5" />
        </span>
        <h2 className="font-semibold">{title}</h2>
      </div>
      <div className="text-muted-foreground mt-3 text-sm">{children}</div>
    </div>
  );
}
