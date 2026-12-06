import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiEnvelope } from '../models/interfaces/auth.interface';

export interface UploadResult {
  url: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

@Injectable({
  providedIn: 'root',
})
export class UploadService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/uploads`;

  uploadImage(file: File): Observable<ApiEnvelope<UploadResult>> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<ApiEnvelope<UploadResult>>(`${this.apiUrl}/image`, formData);
  }

  uploadFile(file: File): Observable<ApiEnvelope<UploadResult>> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<ApiEnvelope<UploadResult>>(`${this.apiUrl}/file`, formData);
  }
}
