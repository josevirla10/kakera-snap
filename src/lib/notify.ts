// System notifications (Windows toast), asking for permission the first time.
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'

let granted: boolean | null = null

export async function notify(title: string, body?: string) {
  try {
    if (granted === null) {
      granted = await isPermissionGranted()
      if (!granted) granted = (await requestPermission()) === 'granted'
    }
    if (granted) sendNotification({ title, body })
  } catch {
    // Notifications are a nicety; never let them break a capture.
  }
}
