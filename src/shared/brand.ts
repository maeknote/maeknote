// The name, links and update feed of this build. Everything brand-specific lives in
// brand.json, so a fork renames the app in one place (plus "productName" in package.json,
// which Electron uses for the profile folder).
import brand from '../../brand.json'

export const BRAND = brand
