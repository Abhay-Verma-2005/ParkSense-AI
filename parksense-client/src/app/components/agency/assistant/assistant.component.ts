import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { apiError } from '../../../core/parking-api';
import { RagApi, RagDocument, RagDocumentDetail } from '../../../core/rag-api';

@Component({
  selector: 'app-assistant',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './assistant.component.html',
  styleUrl: './assistant.component.scss',
})
export class Assistant implements OnInit {
  private readonly rag = inject(RagApi);

  readonly docs = signal<RagDocument[]>([]);
  readonly loadingDocs = signal(true);
  readonly viewedDoc = signal<RagDocumentDetail | null>(null);
  readonly generating = signal(false);
  readonly ingesting = signal(false);
  readonly docTitle = signal('');
  readonly docContent = signal('');
  readonly docError = signal('');
  readonly docStatus = signal('');

  ngOnInit(): void {
    void this.loadDocs();
  }

  async loadDocs(): Promise<void> {
    this.loadingDocs.set(true);
    this.docError.set('');
    try {
      this.docs.set(await this.rag.listDocuments());
    } catch (e) {
      this.docError.set(apiError(e));
    } finally {
      this.loadingDocs.set(false);
    }
  }

  async generatePdf(): Promise<void> {
    this.generating.set(true);
    this.docError.set('');
    this.docStatus.set('');
    try {
      const res = await this.rag.generatePdf();
      this.docStatus.set(`Generated & indexed "${res.title}" (${res.chunks} chunks).`);
      await this.loadDocs();
      await this.viewDoc(res.document_id);
    } catch (e) {
      this.docError.set(apiError(e));
    } finally {
      this.generating.set(false);
    }
  }

  async addPolicy(): Promise<void> {
    this.ingesting.set(true);
    this.docError.set('');
    this.docStatus.set('');
    try {
      const res = await this.rag.addTextDocument(this.docTitle().trim(), 'operations', this.docContent().trim());
      this.docTitle.set('');
      this.docContent.set('');
      this.docStatus.set(`Saved & indexed "${res.title}" (${res.chunks} chunks).`);
      await this.loadDocs();
    } catch (e) {
      this.docError.set(apiError(e));
    } finally {
      this.ingesting.set(false);
    }
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.ingesting.set(true);
    this.docError.set('');
    this.docStatus.set('');
    try {
      const res = await this.rag.uploadDocument(file, this.docTitle(), 'operations');
      this.docTitle.set('');
      this.docStatus.set(`Uploaded & indexed "${res.title}" (${res.chunks} chunks).`);
      await this.loadDocs();
    } catch (e) {
      this.docError.set(apiError(e));
    } finally {
      input.value = '';
      this.ingesting.set(false);
    }
  }

  async viewDoc(id: string): Promise<void> {
    this.docError.set('');
    try {
      this.viewedDoc.set(await this.rag.getDocument(id));
    } catch (e) {
      this.docError.set(apiError(e));
    }
  }

  async openPdf(id: string): Promise<void> {
    this.docError.set('');
    try {
      const blob = await this.rag.downloadDocumentPdf(id);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      this.docError.set(apiError(e));
    }
  }

  async removeDoc(id: string): Promise<void> {
    this.docError.set('');
    try {
      await this.rag.deleteDocument(id);
      this.docs.update(list => list.filter(d => d.id !== id));
      if (this.viewedDoc()?.id === id) this.viewedDoc.set(null);
    } catch (e) {
      this.docError.set(apiError(e));
    }
  }
}
