"use client";

import { useState, useRef, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { usePageNavigation } from "./PageLoadingOverlay";

interface Creator {
  id: string;
  name: string;
  handle: string;
}

interface CreatorSearchSelectProps {
  paramKey: "artist" | "translator";
  label: string;
  creators: Creator[];
  selectedHandle: string;
  lazyLoad?: boolean;
}

const MAX_VISIBLE_ITEMS = 80;
const lazyCreatorCache: Partial<Record<"artist" | "translator", Creator[]>> =
  {};
const lazyCreatorInFlight: Partial<
  Record<"artist" | "translator", Promise<Creator[]>>
> = {};

function formatHandle(handle: string) {
  if (!handle) return "";
  return handle.startsWith("@") ? handle : `@${handle}`;
}

export default function CreatorSearchSelect({
  paramKey,
  label,
  creators,
  selectedHandle,
  lazyLoad = false,
}: CreatorSearchSelectProps) {
  const searchParams = useSearchParams();
  const { navigate, isPending } = usePageNavigation();

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [lazyCreators, setLazyCreators] = useState<Creator[] | null>(() =>
    lazyLoad ? lazyCreatorCache[paramKey] || null : null,
  );
  const [isLoadingList, setIsLoadingList] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const effectiveCreators =
    lazyLoad && lazyCreators ? lazyCreators : creators;

  const activeCreator =
    effectiveCreators.find((c) => c.handle === selectedHandle) ||
    creators.find((c) => c.handle === selectedHandle);

  const filteredCreators = effectiveCreators.filter((c) => {
    const q = query.toLowerCase().trim().replace(/^@/, "");
    if (!q) return true;
    const cleanHandle = c.handle.toLowerCase().replace(/^@/, "");
    return c.name.toLowerCase().includes(q) || cleanHandle.includes(q);
  });

  const visibleCreators = filteredCreators.slice(0, MAX_VISIBLE_ITEMS);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleToggleOpen = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);

    if (nextOpen && lazyLoad) {
      if (lazyCreatorCache[paramKey]) {
        if (!lazyCreators) {
          setLazyCreators(lazyCreatorCache[paramKey]!);
        }
        return;
      }

      setIsLoadingList(true);
      const promise =
        lazyCreatorInFlight[paramKey] ||
        fetch(`/api/creators?role=${paramKey}`)
          .then((res) => (res.ok ? res.json() : { items: [] }))
          .then((data) => {
            const items = Array.isArray(data.items)
              ? (data.items as Creator[])
              : [];
            lazyCreatorCache[paramKey] = items;
            return items;
          })
          .catch(() => [] as Creator[])
          .finally(() => {
            delete lazyCreatorInFlight[paramKey];
          });

      lazyCreatorInFlight[paramKey] = promise;
      promise.then((items) => {
        setLazyCreators(items);
        setIsLoadingList(false);
      });
    }
  };

  const handleSelect = (handle: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (handle && handle !== "all") {
      params.set(paramKey, handle);
    } else {
      params.delete(paramKey);
    }
    params.set("page", "1");
    navigate(`/?${params.toString()}`);
    setIsOpen(false);
    setQuery("");
  };

  return (
    <div className="relative w-full" ref={containerRef}>
      {/* Button to toggle the dropdown */}
      <button
        type="button"
        disabled={isPending}
        onClick={handleToggleOpen}
        className="w-full h-10 px-3 rounded-lg bg-[#0b1622] border border-[#27364b] hover:border-[#3db4f2]/70 text-left text-xs text-white flex items-center justify-between transition focus:outline-none focus:border-[#3db4f2] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        <span className="truncate pr-2">
          {activeCreator
            ? `${activeCreator.name} (${formatHandle(activeCreator.handle)})`
            : selectedHandle && selectedHandle !== "all"
              ? formatHandle(selectedHandle)
              : label}
        </span>
        <span className="text-[#8ba0b2] text-[10px] shrink-0">▼</span>
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-[#0b1622] border border-[#27364b] rounded-xl shadow-2xl overflow-hidden">
          {/* Search */}
          <div className="p-2 border-b border-[#1e2d42]">
            <input
              type="text"
              autoFocus
              disabled={isPending}
              placeholder={`Search ${paramKey} or @handle...`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md bg-[#151f2e] border border-[#27364b] text-xs text-white placeholder-[#5a6f82] focus:outline-none focus:border-[#3db4f2] disabled:opacity-50"
            />
          </div>

          {/* Results */}
          <div className="max-h-60 overflow-y-auto py-1 divide-y divide-[#1e2d42]/40 text-xs">
            <div
              onClick={() => !isPending && handleSelect("all")}
              className={`px-3 py-2 cursor-pointer transition hover:bg-[#151f2e] hover:text-[#3db4f2] ${
                !selectedHandle || selectedHandle === "all"
                  ? "text-[#3db4f2] font-bold bg-[#151f2e]/60"
                  : "text-[#8ba0b2]"
              }`}
            >
              {label}
            </div>

            {isLoadingList ? (
              <div className="px-3 py-4 text-center text-[#7a93a8] text-xs animate-pulse">
                Loading {paramKey}s...
              </div>
            ) : visibleCreators.length === 0 ? (
              <div className="px-3 py-4 text-center text-[#5a6f82] text-xs">
                No {paramKey} found
              </div>
            ) : (
              <>
                {visibleCreators.map((creator) => (
                  <div
                    key={creator.id}
                    onClick={() => !isPending && handleSelect(creator.handle)}
                    className={`px-3 py-2 cursor-pointer transition hover:bg-[#151f2e] flex flex-col ${
                      selectedHandle === creator.handle
                        ? "text-[#3db4f2] font-semibold bg-[#151f2e]/80"
                        : "text-zinc-200"
                    }`}
                  >
                    <span className="truncate">{creator.name}</span>
                    <span className="text-[10px] text-[#5a6f82]">
                      {formatHandle(creator.handle)}
                    </span>
                  </div>
                ))}
                {filteredCreators.length > MAX_VISIBLE_ITEMS && (
                  <div className="px-3 py-2 text-center text-[10px] text-[#647b93] bg-[#09121e]">
                    Showing {MAX_VISIBLE_ITEMS} of{" "}
                    {filteredCreators.length.toLocaleString()} — type to narrow
                    down
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
