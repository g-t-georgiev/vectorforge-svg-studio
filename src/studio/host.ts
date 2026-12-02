import { createContext, useContext } from 'react';
import { downloadBlob } from '../shared/download';

/** A file derived from the document (an SVG copy or a PNG render) that the user saves. */
export interface ExportRequest {
  suggestedName: string;
  data: Blob;
}

/**
 * What the studio needs from the environment it runs in. The document text itself flows
 * through StudioShell props; the host covers side effects that differ per target.
 */
export interface StudioHost {
  kind: 'web' | 'vscode';
  /** Web: browser download. VS Code: native save dialog next to the document. */
  exportFile: (request: ExportRequest) => void | Promise<void>;
}

export const webStudioHost: StudioHost = {
  kind: 'web',
  exportFile: ({ data, suggestedName }) => downloadBlob(data, suggestedName),
};

export const StudioHostContext = createContext<StudioHost>(webStudioHost);

export function useStudioHost(): StudioHost {
  return useContext(StudioHostContext);
}
