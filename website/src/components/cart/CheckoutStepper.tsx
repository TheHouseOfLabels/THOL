import { Check } from "lucide-react";

interface CheckoutStepperProps {
  activeStep: "bag" | "address" | "payment";
}

const STEPS: Array<{ id: CheckoutStepperProps["activeStep"]; label: string }> = [
  { id: "bag", label: "Bag" },
  { id: "address", label: "Address" },
  { id: "payment", label: "Payment" },
];

export function CheckoutStepper({ activeStep }: CheckoutStepperProps) {
  const activeIdx = STEPS.findIndex((s) => s.id === activeStep);

  return (
    <nav aria-label="Checkout progress" className="mb-6">
      <ol className="flex items-center justify-center gap-2 text-xs font-semibold sm:gap-4">
        {STEPS.map((step, idx) => {
          const isCompleted = idx < activeIdx;
          const isCurrent = idx === activeIdx;
          return (
            <li key={step.id} className="flex items-center gap-2 sm:gap-4">
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={`inline-flex items-center gap-1.5 ${
                  isCurrent
                    ? "text-obsidian"
                    : isCompleted
                      ? "text-emerald"
                      : "text-ink-muted"
                }`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                    isCurrent
                      ? "bg-obsidian text-canvas"
                      : isCompleted
                        ? "bg-emerald text-canvas"
                        : "border border-hairline bg-surface text-ink-muted"
                  }`}
                >
                  {isCompleted ? <Check className="h-3 w-3" aria-hidden="true" /> : idx + 1}
                </span>
                <span className={isCurrent ? "underline decoration-obsidian underline-offset-4" : ""}>
                  {step.label}
                </span>
              </span>
              {idx < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`h-px w-8 sm:w-14 ${
                    isCompleted ? "bg-emerald" : "bg-hairline"
                  }`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

