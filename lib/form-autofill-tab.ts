import {
  FORM_AUTOFILL_APPLY,
  FORM_AUTOFILL_SCAN,
  type FormAutofillApplyMessage,
  type FormAutofillApplyResponse,
  type FormAutofillScanResponse
} from "~lib/form-autofill-messages"

export async function requestFormAutofillScan(): Promise<FormAutofillScanResponse> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) {
    return { ok: false, error: "No active tab." }
  }
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id!, { type: FORM_AUTOFILL_SCAN }, (response) => {
      if (chrome.runtime.lastError) {
        resolve({
          ok: false,
          error:
            chrome.runtime.lastError.message ||
            "Could not reach this page. Refresh the tab and try again."
        })
        return
      }
      resolve(
        (response as FormAutofillScanResponse) || {
          ok: false,
          error: "Unexpected response from the page."
        }
      )
    })
  })
}

export async function requestFormAutofillApply(
  fills: FormAutofillApplyMessage["fills"]
): Promise<FormAutofillApplyResponse> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) {
    return { ok: false, error: "No active tab." }
  }
  return new Promise((resolve) => {
    const msg: FormAutofillApplyMessage = { type: FORM_AUTOFILL_APPLY, fills }
    chrome.tabs.sendMessage(tab.id!, msg, (response) => {
      if (chrome.runtime.lastError) {
        resolve({
          ok: false,
          error: chrome.runtime.lastError.message || "Apply failed."
        })
        return
      }
      resolve(
        (response as FormAutofillApplyResponse) || {
          ok: false,
          error: "Unexpected response from the page."
        }
      )
    })
  })
}
