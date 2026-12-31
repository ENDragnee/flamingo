import { cn } from "@waldo/ui/lib/utils";

interface PrintedCodeProps {
  label: string;
  /** Said beside the card on the screen; it is not printed. */
  section: string;
  image: string;
  /** Alone on its page, not one of a sheet. */
  large?: boolean;
}

/**
 * One table's code as it is printed (EPIC-08/D19): dark on white in either
 * theme, never split over two pages, and big enough to scan at arm's length
 * (a code of about 4 cm on the sheet, 8 cm alone). The image has its own
 * quiet zone.
 */
export function PrintedCode({ label, section, image, large = false }: PrintedCodeProps) {
  return (
    <figure
      className={cn(
        "flex break-inside-avoid flex-col items-center rounded-lg border border-neutral-400 bg-white text-center text-black",
        large ? "max-w-[12cm] p-5" : "p-3 print:p-[2mm]",
      )}
    >
      {/* oxlint-disable-next-line nextjs/no-img-element -- drawn in the page itself, so there is nothing to optimise, and it must not load lazily: it would be missing on paper */}
      <img
        src={image}
        alt={`QR code for table ${label}`}
        className={cn("aspect-square max-w-full", large ? "w-[10cm]" : "w-[5cm]")}
      />
      <figcaption className="flex w-full flex-col gap-1 pb-1">
        <b className={cn("leading-tight wrap-anywhere", large ? "text-4xl" : "text-xl")}>
          Table {label}
        </b>
        <span className={large ? "text-lg" : "text-sm"}>
          Scan to see the menu and call a waiter
        </span>
        <span className="text-sm wrap-anywhere text-neutral-600 print:hidden">{section}</span>
      </figcaption>
    </figure>
  );
}
