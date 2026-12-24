"use client";

import { createContext, useContext } from "react";
import { usePathname } from "next/navigation";
import ChristmasAtmosphere from "@/components/ChristmasAtmosphere";
import ChristmasSnowfall from "@/components/ChristmasSnowfall";
import type { SiteThemeId, SnowIntensity } from "@/lib/site-settings";

interface SiteThemeContextValue {
  theme: SiteThemeId;
  snowIntensity: SnowIntensity;
}

const SiteThemeContext = createContext<SiteThemeContextValue>({
  theme: "default",
  snowIntensity: "off",
});

export function useSiteTheme(): SiteThemeContextValue {
  return useContext(SiteThemeContext);
}

interface SiteThemeProviderProps {
  theme: SiteThemeId;
  snowIntensity: SnowIntensity;
  children: React.ReactNode;
}

export default function SiteThemeProvider({
  theme,
  snowIntensity,
  children,
}: SiteThemeProviderProps) {
  const pathname = usePathname();
  const isAdminRoute = pathname?.startsWith("/admin") ?? false;
  const activeTheme: SiteThemeId =
    !isAdminRoute && theme === "christmas" ? "christmas" : "default";

  return (
    <SiteThemeContext.Provider
      value={{ theme: activeTheme, snowIntensity }}
    >
      <div
        data-site-theme={activeTheme === "christmas" ? "christmas" : undefined}
        className="flex-1 flex flex-col relative overflow-x-clip"
      >
        {activeTheme === "christmas" && (
          <>
            <ChristmasAtmosphere />
            <ChristmasSnowfall intensity={snowIntensity} />
          </>
        )}
        {children}
      </div>
    </SiteThemeContext.Provider>
  );
}
