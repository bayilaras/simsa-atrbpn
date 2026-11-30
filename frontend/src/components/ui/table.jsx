import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Cells wrap long text (unit names, perihal) instead of widening the table, so
 * a list fits a laptop screen without sideways scrolling; pills keep their own
 * nowrap. `responsive` restacks each row into a labelled card below the `sm` breakpoint
 * instead of forcing a long sideways scroll. Cells opt in by carrying a
 * `data-label`, which becomes the row label on narrow screens; cells without one
 * (actions, checkboxes) simply span the card. The transformation lives in
 * index.css because it needs `content: attr(data-label)`.
 */
function Table({
  className,
  responsive = false,
  ...props
}) {
  return (
    <div
      data-slot="table-container"
      className={cn("relative w-full min-w-0", responsive ? "sm:overflow-x-auto" : "overflow-x-auto")}
    >
      <table
        data-slot="table"
        data-responsive={responsive ? "true" : undefined}
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "bg-muted/50 border-t font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "hover:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, scope = "col", ...props }) {
  return (
    <th
      data-slot="table-head"
      scope={scope}
      className={cn(
        "text-foreground h-10 px-2 text-left align-middle font-medium whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-normal break-words [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("text-muted-foreground mt-4 text-sm", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
