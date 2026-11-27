/** Explain why retained debugging packages cannot enter either publication environment. */

/** Supported Desktop release target names. */
export type DesktopQualificationTarget = 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64'

/**
 * Name the qualification a publication requires for one release target.
 * @param target Supported Desktop target.
 * @returns Required packaging qualification.
 */
export function desktopExpectedQualification(target: DesktopQualificationTarget): 'signed' | 'notarized' | 'released'

/**
 * Return rebuilding instructions for debugging packages.
 * @param qualification Recorded package qualification.
 * @returns Diagnostic, or undefined for a non-debugging qualification.
 */
export function desktopPublishQualificationError(qualification: string): string | undefined
