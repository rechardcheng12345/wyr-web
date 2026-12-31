import { ChevronDown } from "lucide-react";

/** Questions as native disclosure rows: the answers are in the HTML even while closed. */
export function FaqList({ faqs }) {
  return (
    <div className="divide-y rounded-2xl border" data-testid="faq-list">
      {faqs.map((f, i) => (
        <details key={f.question} open={i === 0} className="group">
          <summary className="hover:bg-accent/50 focus-visible:ring-ring/50 flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 outline-none focus-visible:ring-[3px] [&::-webkit-details-marker]:hidden">
            <h3 className="leading-snug font-semibold">{f.question}</h3>
            <ChevronDown className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <p className="text-muted-foreground px-5 pb-5 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-line">{f.answer}</p>
        </details>
      ))}
    </div>
  );
}
