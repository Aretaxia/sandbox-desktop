import type { SVGProps } from "react";

export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M16 2.5 29 10v12L16 29.5 3 22V10L16 2.5Z"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="m4.2 10.7 11.8 6.8v11M27.8 10.7 16 17.5"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
