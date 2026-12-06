"use client"

import * as React from "react"
import { format } from "date-fns"
import { id as idLocale } from "date-fns/locale"
import { Calendar as CalendarIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { muatHalaman } from "@/lib/muat-halaman"
import { Button } from "@/components/ui/button"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"

// react-day-picker dimuat saat pemilih tanggal benar-benar dibuka agar halaman
// daftar yang hanya menyimpan filter tanggal di panel terlipat tetap ringan.
const pemuatKalender = muatHalaman(() =>
    import("@/components/ui/calendar").then((m) => ({ default: m.Calendar })),
)
const CalendarTertunda = React.lazy(pemuatKalender)

export function DatePicker({
    date,
    onDateChange,
    placeholder = "Pilih tanggal",
    className,
    id,
    disabled = false,
    'aria-label': ariaLabel,
    'aria-invalid': ariaInvalid,
    'aria-describedby': ariaDescribedBy,
}) {
    const [open, setOpen] = React.useState(false)

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    id={id}
                    variant="outline"
                    disabled={disabled}
                    aria-label={ariaLabel}
                    aria-invalid={ariaInvalid}
                    aria-describedby={ariaDescribedBy}
                    onPointerEnter={() => { if (!disabled) void pemuatKalender() }}
                    onFocus={() => { if (!disabled) void pemuatKalender() }}
                    className={cn(
                        "w-full justify-start text-left font-normal",
                        !date && "text-muted-foreground",
                        className
                    )}
                >
                    <CalendarIcon className="mr-2 h-4 w-4" aria-hidden="true" />
                    {date ? format(date, "dd/MM/yyyy", { locale: idLocale }) : placeholder}
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
                {open && (
                    <React.Suspense fallback={<div className="p-4 text-xs text-muted-foreground">Memuat kalender…</div>}>
                        <CalendarTertunda
                            mode="single"
                            selected={date}
                            defaultMonth={date}
                            onSelect={onDateChange}
                            autoFocus
                            locale={idLocale}
                        />
                    </React.Suspense>
                )}
            </PopoverContent>
        </Popover>
    )
}
