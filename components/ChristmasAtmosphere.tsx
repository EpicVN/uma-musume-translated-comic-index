export default function ChristmasAtmosphere() {
  const bulbs = [
    { color: "#fffbeb", glow: "rgba(255,251,235,0.65)", anim: "xmas-bulb-a", drop: "mt-2" },
    { color: "#fb7185", glow: "rgba(251,113,133,0.65)", anim: "xmas-bulb-b", drop: "mt-4" },
    { color: "#e0f2fe", glow: "rgba(186,230,253,0.7)", anim: "xmas-bulb-c", drop: "mt-2.5" },
    { color: "#fde68a", glow: "rgba(253,230,138,0.65)", anim: "xmas-bulb-a", drop: "mt-4.5" },
    { color: "#34d399", glow: "rgba(52,211,153,0.6)", anim: "xmas-bulb-b", drop: "mt-2" },
    { color: "#ffffff", glow: "rgba(255,255,255,0.75)", anim: "xmas-bulb-c", drop: "mt-4" },
    { color: "#f43f5e", glow: "rgba(244,63,94,0.65)", anim: "xmas-bulb-a", drop: "mt-2.5" },
    { color: "#bae6fd", glow: "rgba(186,230,253,0.7)", anim: "xmas-bulb-b", drop: "mt-4.5" },
    { color: "#fde68a", glow: "rgba(253,230,138,0.65)", anim: "xmas-bulb-c", drop: "mt-2" },
    { color: "#ffffff", glow: "rgba(255,255,255,0.75)", anim: "xmas-bulb-a", drop: "mt-4" },
    { color: "#fb7185", glow: "rgba(251,113,133,0.65)", anim: "xmas-bulb-b", drop: "mt-2.5" },
    { color: "#6ee7b7", glow: "rgba(110,231,183,0.6)", anim: "xmas-bulb-c", drop: "mt-4.5" },
    { color: "#e0f2fe", glow: "rgba(186,230,253,0.7)", anim: "xmas-bulb-a", drop: "mt-2" },
    { color: "#fde68a", glow: "rgba(253,230,138,0.65)", anim: "xmas-bulb-b", drop: "mt-4" },
    { color: "#f43f5e", glow: "rgba(244,63,94,0.65)", anim: "xmas-bulb-c", drop: "mt-2.5" },
    { color: "#ffffff", glow: "rgba(255,255,255,0.75)", anim: "xmas-bulb-a", drop: "mt-4" },
  ];

  return (
    <>
      {/* Crisp Frosted-Moonlight & Snowy Winter Ambient Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[56rem] h-[20rem] rounded-full bg-sky-200 opacity-[0.09] blur-[130px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 -left-16 w-[28rem] h-[28rem] rounded-full bg-cyan-200 opacity-[0.06] blur-[130px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-16 w-[26rem] h-[26rem] rounded-full bg-rose-400 opacity-[0.055] blur-[130px]"
      />

      {/* Frosted Snow Rim Along Top Viewport Edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-1.5 bg-linear-to-b from-white/30 via-sky-100/12 to-transparent z-20"
      />

      {/* True-Aspect Unstretched Fairy Lights Garland */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 z-20 overflow-hidden h-12 select-none"
      >
        {/* Delicate Scalloped Cord */}
        <svg
          viewBox="0 0 1200 32"
          preserveAspectRatio="none"
          className="absolute top-0 inset-x-0 w-full h-8"
        >
          <path
            d="M0,4 Q75,24 150,7 T300,7 T450,7 T600,7 T750,7 T900,7 T1050,7 T1200,5"
            fill="none"
            stroke="rgba(226, 242, 255, 0.28)"
            strokeWidth="1.5"
          />
        </svg>

        {/* Crisp Unstretched Glowing Bulbs */}
        <div className="relative flex items-start justify-between px-4 sm:px-8 max-w-[1800px] mx-auto">
          {bulbs.map((b, idx) => (
            <div
              key={idx}
              className={`${idx % 2 === 1 ? "hidden sm:flex" : "flex"} flex-col items-center ${b.drop} ${b.anim}`}
            >
              <span className="w-1.5 h-1.5 rounded-t-[2px] bg-slate-300/50" />
              <span
                style={{
                  backgroundColor: b.color,
                  boxShadow: `0 0 10px 2px ${b.glow}, 0 0 20px 3px ${b.glow}`,
                }}
                className="w-2.5 h-3 rounded-full relative"
              >
                <span className="absolute top-0.5 left-0.5 w-1 h-1 rounded-full bg-white/90" />
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
