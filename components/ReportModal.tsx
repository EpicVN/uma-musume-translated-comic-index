"use client";

export interface ReportTagItem {
  id?: string;
  name: string;
  slug?: string;
}

export interface ReportModalProps {
  postId: string;
  origId?: string;
  transId?: string;
  postTitle?: string;
  thumbnailUrl?: string;
  currentTags?: ReportTagItem[];
}

export const REPORT_MODAL_EVENT = "uma-open-report-modal";

export default function ReportModal({
  postId,
  origId,
  transId,
  postTitle,
  thumbnailUrl,
  currentTags = [],
}: ReportModalProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent<ReportModalProps>(REPORT_MODAL_EVENT, {
              detail: {
                postId,
                origId,
                transId,
                postTitle,
                thumbnailUrl,
                currentTags,
              },
            }),
          );
        }
      }}
      className="inline-flex items-center justify-center gap-1.5 px-2 md:px-2.5 py-1.5 rounded-xl bg-[#151f2e] hover:bg-[#1f2d42] border border-[#27364b] hover:border-[#3db4f2]/60 text-[11px] text-[#8ba0b2] hover:text-[#3db4f2] transition group cursor-pointer active:scale-95"
      title="Report / Tags Issue"
    >
      <svg
        className="w-3.5 h-3.5 text-[#8ba0b2] group-hover:text-[#3db4f2] transition shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 21v-4m0 0V5a2 2 0 012-2h6.5l1 1H21l-3 6 3 6h-8.5l-1-1H5a2 2 0 00-2 2zm9-13.5V9"
        />
      </svg>

      <span className="hidden md:inline">Tags/Reports</span>
    </button>
  );
}
