import { preview } from "dslinter/preview";
import type { PreviewAdapter } from "dslinter/preview";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { Toaster } from "./resources/js/components/ui/sonner";

export default {
    // Icon renders nothing without an icon component, which sample data cannot express.
    fixtures: {
        Icon: { iconNode: Star },
    },
    previews: {
        Toaster: preview(Toaster, ({ node }) => (
            <>
                {node}
                <button
                    type="button"
                    onClick={() => toast("Example notification")}
                >
                    Show notification
                </button>
            </>
        )),
    },
} satisfies PreviewAdapter;
