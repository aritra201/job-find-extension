/** Content script ↔ popup: scan inputs on the application page. */
export const FORM_AUTOFILL_SCAN = "HIREREACH_FORM_AUTOFILL_SCAN" as const

/** Apply values to elements marked during the last scan (same tab). */
export const FORM_AUTOFILL_APPLY = "HIREREACH_FORM_AUTOFILL_APPLY" as const

export type FormFieldPayload = {
  field_key: string
  tagName: string
  type?: string
  name?: string
  id?: string
  label?: string
  placeholder?: string
  options?: string[]
}

export type FormAutofillScanResponse =
  | { ok: true; fields: FormFieldPayload[] }
  | { ok: false; error: string }

export type FormAutofillApplyMessage = {
  type: typeof FORM_AUTOFILL_APPLY
  fills: { field_key: string; value: string }[]
}

export type FormAutofillApplyResponse =
  | { ok: true; applied: number }
  | { ok: false; error: string }
