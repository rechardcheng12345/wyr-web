import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

export function ErrorState({ message, onRetry }) {
  const t = useT();
  return (
    <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-xl border border-dashed py-16 text-center">
      <AlertTriangle className="size-8" />
      <p className="text-foreground font-medium">{t("Something went wrong")}</p>
      <p className="max-w-sm text-sm">{message ?? t("We couldn't load this right now. Please try again.")}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t("Try again")}
        </Button>
      )}
    </div>
  );
}
