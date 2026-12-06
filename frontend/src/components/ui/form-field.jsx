import { useId } from 'react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

// Teks bantuan memakai id `${id}-petunjuk` agar dapat dirujuk aria-describedby.
const idPetunjuk = (id) => `${id}-petunjuk`

/**
 * Label + kontrol + teks bantuan yang saling terhubung.
 *
 * Kontrol mendapat id dari `htmlFor` bila diberikan, atau dari useId bila
 * tidak. Agar id itu sampai ke kontrolnya, `children` boleh berupa fungsi:
 *
 *   <FormField label="Nama">
 *       {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} />}
 *   </FormField>
 *
 * Untuk Select Radix, berikan id pada SelectTrigger.
 */
export function FormField({ label, required, hint, children, icon: Icon, htmlFor, className, labelClassName }) {
    const otomatis = useId()
    const id = htmlFor || otomatis
    const describedBy = hint ? idPetunjuk(id) : undefined
    return (
        <div className={cn('space-y-1.5', className)}>
            <Label htmlFor={id} className={cn('text-foreground font-medium flex items-center gap-2', labelClassName)}>
                {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
                {label}
                {required && <span className="text-destructive" aria-hidden="true">*</span>}
            </Label>
            {typeof children === 'function' ? children({ id, describedBy }) : children}
            {hint && (
                <p id={describedBy} className="text-xs text-muted-foreground italic mt-0.5">{hint}</p>
            )}
        </div>
    )
}

export default FormField
