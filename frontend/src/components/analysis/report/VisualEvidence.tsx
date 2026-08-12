import { Eye } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../ui/accordion";

/** Section 2 — Visual Evidence (§10): image + synthesized description + per-patch accordion. */
export function VisualEvidence({
  synthesizedDescription,
  patchDescriptions,
  imageUrl,
}: {
  synthesizedDescription: string | null;
  patchDescriptions: string[];
  imageUrl: string | null;
}) {
  const tiled = patchDescriptions.length > 1;

  return (
    <div className="fade-up overflow-hidden rounded-md bg-surface-container-low">
      <div className="flex items-center gap-sm border-b border-outline-variant/15 px-xl py-lg">
        <Eye size={14} className="text-primary" />
        <span className="font-mono text-label-md font-medium uppercase tracking-[0.12em] text-on-surface-variant">
          Visual Evidence · vLLM
        </span>
      </div>

      <div className="flex gap-lg p-xl">
        {imageUrl && (
          <img
            src={imageUrl}
            alt="Analyzed scene"
            className="h-24 w-32 flex-shrink-0 rounded-sm border border-outline-variant/15 object-cover"
          />
        )}
        <p className="max-h-48 overflow-y-auto font-body text-body-sm leading-relaxed text-on-surface-variant">
          {synthesizedDescription || "No description available."}
        </p>
      </div>

      {tiled && (
        <div className="border-t border-outline-variant/15 px-xl">
          <Accordion type="single" collapsible>
            <AccordionItem value="patches">
              <AccordionTrigger>
                <span className="font-mono text-label-md uppercase tracking-[0.08em]">
                  Per-patch descriptions · {patchDescriptions.length} tiles
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="max-h-64 space-y-1.5 overflow-y-auto">
                  {patchDescriptions.map((p, i) => (
                    <div
                      key={i}
                      className="rounded-sm border border-outline-variant/15 bg-on-surface/[0.025] px-md py-2 font-body text-label-md leading-relaxed text-on-surface-variant"
                    >
                      <span className="mr-sm font-mono text-label-sm text-primary">[{i}]</span>
                      {p}
                    </div>
                  ))}
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      )}
    </div>
  );
}
