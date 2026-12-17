import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

const ragRoot = ((window as Window & { PARKSENSE_RAG_URL?: string }).PARKSENSE_RAG_URL ?? 'http://localhost:8000').replace(/\/$/, '') + '/v1';

export type RagDocType = 'pricing' | 'vehicle_rules' | 'billing' | 'operations' | 'other';

export interface RagDocument {
  id: string;
  title: string;
  doc_type: string;
  source: string;
  filename: string | null;
  version: number;
  chunk_count: number;
  flagged_chunks: number;
  updated_at: string;
}

export interface RagDocumentDetail extends RagDocument {
  content: string;
}

export interface RagIngestResponse {
  document_id: string;
  title: string;
  version: number;
  chunks: number;
  flagged_chunks: number;
  unchanged: boolean;
}

export interface RagHit {
  document_id: string;
  title: string;
  heading: string;
  snippet: string;
  score: number;
}

export interface RagPublicHit extends RagHit {
  agency_id: string;
}

export interface RagAskResponse {
  answer: string;
  hits: RagHit[];
}

export interface RagUserAskResponse {
  answer: string;
  action: 'agencies' | 'bookings' | 'info' | null;
  action_label: string | null;
  hits: RagPublicHit[];
}

@Injectable({ providedIn: 'root' })
export class RagApi {
  private readonly http = inject(HttpClient);

  listDocuments(): Promise<RagDocument[]> {
    return firstValueFrom(this.http.get<RagDocument[]>(`${ragRoot}/documents`));
  }

  getDocument(id: string): Promise<RagDocumentDetail> {
    return firstValueFrom(this.http.get<RagDocumentDetail>(`${ragRoot}/documents/${encodeURIComponent(id)}`));
  }

  downloadDocumentPdf(id: string): Promise<Blob> {
    return firstValueFrom(this.http.get(`${ragRoot}/documents/${encodeURIComponent(id)}/pdf`, { responseType: 'blob' }));
  }

  generatePdf(): Promise<RagIngestResponse> {
    return firstValueFrom(this.http.post<RagIngestResponse>(`${ragRoot}/documents/generate-pdf`, {}));
  }

  addTextDocument(title: string, docType: RagDocType, content: string): Promise<RagIngestResponse> {
    return firstValueFrom(this.http.post<RagIngestResponse>(`${ragRoot}/documents/text`, { title, doc_type: docType, content }));
  }

  uploadDocument(file: File, title: string, docType: RagDocType): Promise<RagIngestResponse> {
    const form = new FormData();
    form.append('file', file);
    if (title.trim()) form.append('title', title.trim());
    form.append('doc_type', docType);
    return firstValueFrom(this.http.post<RagIngestResponse>(`${ragRoot}/documents`, form));
  }

  deleteDocument(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${ragRoot}/documents/${encodeURIComponent(id)}`));
  }

  ask(query: string, k = 5): Promise<RagAskResponse> {
    return firstValueFrom(this.http.post<RagAskResponse>(`${ragRoot}/ask`, { query, k }));
  }

  search(query: string, k = 6): Promise<RagHit[]> {
    return firstValueFrom(this.http.post<RagHit[]>(`${ragRoot}/search`, { query, k }));
  }

  publicSearch(query: string, k = 6): Promise<RagPublicHit[]> {
    return firstValueFrom(this.http.post<RagPublicHit[]>(`${ragRoot}/public/search`, { query, k }));
  }

  userAsk(body: { query: string; city?: string; latitude?: number; longitude?: number; vehicle_kind?: string; k?: number }): Promise<RagUserAskResponse> {
    return firstValueFrom(this.http.post<RagUserAskResponse>(`${ragRoot}/user/ask`, body));
  }
}
