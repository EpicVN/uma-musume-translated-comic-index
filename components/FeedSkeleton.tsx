export default function FeedSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-5 w-48 rounded-lg bg-[#152234] animate-pulse" />
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-3xl overflow-hidden bg-[#101b2a] border border-[#1d2e44] shadow-lg"
          >
            <div className="aspect-[3/4] w-full bg-linear-to-b from-[#17263a] to-[#0e1826] animate-pulse" />
            <div className="p-3.5 space-y-2.5">
              <div className="h-3.5 w-3/4 rounded-md bg-[#1a2b40] animate-pulse" />
              <div className="h-3 w-1/2 rounded-md bg-[#162436] animate-pulse" />
              <div className="flex items-center justify-between pt-1">
                <div className="h-6 w-20 rounded-lg bg-[#162436] animate-pulse" />
                <div className="h-3 w-16 rounded-md bg-[#162436] animate-pulse" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
