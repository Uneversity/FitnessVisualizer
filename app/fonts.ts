import { Barlow, Barlow_Condensed } from "next/font/google";

// Shared page type: a heavy condensed face for headlines and numbers, its
// regular-width sibling for body copy. Exposed as CSS variables
// (--font-display, --font-body) so any child component can use them.
export const display = Barlow_Condensed({
    subsets: ["latin"],
    weight: ["600", "800"],
    variable: "--font-display",
});

export const body = Barlow({
    subsets: ["latin"],
    weight: ["400", "500", "600"],
    variable: "--font-body",
});

// Put this on a page's root element to turn both fonts on for that page.
export const fontVariables = `${display.variable} ${body.variable}`;
