// The app's own URL schemes, and the rule that previewed pages cannot use the network.

import { protocol, session } from 'electron'
import { join } from 'path'
import { APP_UI_SCHEME } from '../../shared/appDocument'
import { MEDIA_PROTOCOL } from '../../shared/constants'
import { mediaStreams } from '../resources'
import { appUiResponse } from '../security/appUiProtocol'
import { isLegacyUiFile } from '../security/legacyCsvViews'
import { requestExternalUrl } from '../windows/externalUrls'
import { customPageHost } from './htmlPages'

const HTML_PREVIEW_PROTOCOL = 'maek-preview'

/** Must run before the app is ready. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_PROTOCOL,
      privileges: { standard: true, secure: true, stream: true }
    },
    {
      scheme: APP_UI_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
    },
    {
      scheme: HTML_PREVIEW_PROTOCOL,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ])
}

function isHtmlPreviewUrl(value: string): boolean {
  try {
    return new URL(value).protocol === `${HTML_PREVIEW_PROTOCOL}:`
  } catch {
    return false
  }
}

export function registerProtocols(): void {
  protocol.handle(APP_UI_SCHEME, (request) =>
    appUiResponse(request, join(__dirname, '../renderer'))
  )
  protocol.handle(MEDIA_PROTOCOL, (request) => mediaStreams.handle(request))
  protocol.handle(HTML_PREVIEW_PROTOCOL, (request) => customPageHost.handle(request))

  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] },
    (details, callback) => {
      if (
        new URL(details.url).protocol === 'file:' &&
        details.webContentsId !== undefined &&
        details.webContentsId > 0
      ) {
        callback({ cancel: !isLegacyUiFile(details.webContentsId, details.url) })
        return
      }
      const requestDetails = details as { initiator?: string; referrer?: string }
      const initiator = requestDetails.initiator ?? ''
      const referrer = requestDetails.referrer ?? ''
      const isFromHtmlPreview =
        isHtmlPreviewUrl(initiator) || isHtmlPreviewUrl(referrer) || isHtmlPreviewUrl(details.url)
      const isNavigation =
        details.resourceType === 'mainFrame' || details.resourceType === 'subFrame'

      if (isFromHtmlPreview && isNavigation) {
        requestExternalUrl(details.url, details.webContentsId)
      }

      callback({
        cancel: isFromHtmlPreview
      })
    }
  )
}
