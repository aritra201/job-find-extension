import type { PlasmoCSConfig } from "plasmo"

import {
  FORM_AUTOFILL_APPLY,
  FORM_AUTOFILL_SCAN,
  type FormAutofillApplyMessage,
  type FormAutofillApplyResponse,
  type FormAutofillScanResponse,
  type FormFieldPayload
} from "~lib/form-autofill-messages"

export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  run_at: "document_idle"
}

const ATTR = "data-hirereach-autofill-id"

function clearMarkers() {
  document.querySelectorAll(`[${ATTR}]`).forEach((el) => {
    el.removeAttribute(ATTR)
  })
}

function labelTextFor(el: HTMLElement): string {
  const id = el.getAttribute("id")
  if (id) {
    try {
      const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`)
      if (lab?.textContent) return lab.textContent.trim()
    } catch {
      /* ignore */
    }
  }
  const parentLabel = el.closest("label")
  if (parentLabel?.textContent) return parentLabel.textContent.trim()
  const aria = el.getAttribute("aria-label")
  if (aria) return aria.trim()
  return ""
}

function collectFillableElements(): HTMLElement[] {
  const sel =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"]):not([type="password"]), textarea, select'
  const nodes = document.querySelectorAll<HTMLElement>(sel)
  const out: HTMLElement[] = []
  nodes.forEach((el) => {
    if (el.closest("[contenteditable]")) return
    if (el.hasAttribute("disabled") || el.hasAttribute("readonly")) return
    const tag = el.tagName.toLowerCase()
    if (tag === "input") {
      const t = (el as HTMLInputElement).type?.toLowerCase() || "text"
      if (t === "hidden" || t === "file" || t === "password") return
    }
    out.push(el)
  })
  return out
}

function optionStrings(sel: HTMLSelectElement): string[] {
  return Array.from(sel.options)
    .slice(0, 35)
    .map((o) => `${o.value}|${(o.text || "").trim()}`)
}

function scanPage(): FormAutofillScanResponse {
  try {
    clearMarkers()
    const els = collectFillableElements()
    const fields: FormFieldPayload[] = []
    els.forEach((el, i) => {
      const field_key = String(i)
      el.setAttribute(ATTR, field_key)
      const tagName = el.tagName.toLowerCase()
      const label = labelTextFor(el)
      if (tagName === "select") {
        const s = el as HTMLSelectElement
        fields.push({
          field_key,
          tagName,
          name: s.name || undefined,
          id: s.id || undefined,
          label: label || undefined,
          options: optionStrings(s)
        })
        return
      }
      const inp = el as HTMLInputElement
      fields.push({
        field_key,
        tagName,
        type: inp.type || "text",
        name: inp.name || undefined,
        id: inp.id || undefined,
        label: label || undefined,
        placeholder: inp.placeholder || undefined
      })
    })
    return { ok: true, fields }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Scan failed"
    }
  }
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype
  const desc = Object.getOwnPropertyDescriptor(proto, "value")
  if (desc?.set) {
    desc.set.call(el, value)
  } else {
    el.value = value
  }
}

function applyFill(el: HTMLElement, raw: string): boolean {
  const tag = el.tagName.toLowerCase()
  const v = raw

  if (tag === "textarea") {
    const ta = el as HTMLTextAreaElement
    setNativeValue(ta, v)
    ta.dispatchEvent(new Event("input", { bubbles: true }))
    ta.dispatchEvent(new Event("change", { bubbles: true }))
    return true
  }

  if (tag === "select") {
    const sel = el as HTMLSelectElement
    const want = v.trim()
    let hit = Array.from(sel.options).find((o) => o.value === want)
    if (!hit) {
      hit = Array.from(sel.options).find(
        (o) => (o.text || "").trim() === want || `${o.value}|${(o.text || "").trim()}` === want
      )
    }
    if (!hit) return false
    sel.value = hit.value
    sel.dispatchEvent(new Event("input", { bubbles: true }))
    sel.dispatchEvent(new Event("change", { bubbles: true }))
    return true
  }

  if (tag === "input") {
    const inp = el as HTMLInputElement
    const type = (inp.type || "text").toLowerCase()
    if (type === "checkbox" || type === "radio") {
      const low = v.toLowerCase()
      const should =
        low === "true" ||
        low === "yes" ||
        low === "1" ||
        low === "on" ||
        (inp.value && v === inp.value)
      inp.checked = Boolean(should)
      inp.dispatchEvent(new Event("input", { bubbles: true }))
      inp.dispatchEvent(new Event("change", { bubbles: true }))
      return true
    }
    setNativeValue(inp, v)
    inp.dispatchEvent(new Event("input", { bubbles: true }))
    inp.dispatchEvent(new Event("change", { bubbles: true }))
    return true
  }

  return false
}

function applyFills(fills: { field_key: string; value: string }[]): FormAutofillApplyResponse {
  try {
    let applied = 0
    for (const row of fills) {
      const el = document.querySelector<HTMLElement>(`[${ATTR}="${row.field_key}"]`)
      if (!el) continue
      if (applyFill(el, row.value)) applied += 1
    }
    const out: FormAutofillApplyResponse = { ok: true, applied }
    clearMarkers()
    return out
  } catch (e) {
    clearMarkers()
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Apply failed"
    }
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === FORM_AUTOFILL_SCAN) {
    sendResponse(scanPage() as FormAutofillScanResponse)
    return true
  }

  if (message?.type === FORM_AUTOFILL_APPLY) {
    const m = message as FormAutofillApplyMessage
    sendResponse(applyFills(m.fills || []) as FormAutofillApplyResponse)
    return true
  }

  return undefined
})

export {}
