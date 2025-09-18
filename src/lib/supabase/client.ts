import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database';

export class SupabaseClient {
  private supabase;
  private adminSupabase;

  constructor(
    supabaseUrl: string,
    anonKey: string,
    serviceRoleKey: string
  ) {
    // Regular client for user operations
    this.supabase = createClient<Database>(supabaseUrl, anonKey);
    
    // Admin client for privileged operations
    this.adminSupabase = createClient<Database>(supabaseUrl, serviceRoleKey);
  }

  // Vector similarity search for chunks
  async searchChunks(
    queryEmbedding: number[],
    options: {
      projectId?: number;
      documentId?: string;
      limit?: number;
      threshold?: number;
      useHybrid?: boolean;
      queryText?: string;
    } = {}
  ) {
    const { projectId, documentId, limit = 10, threshold = 0.7, useHybrid = false, queryText } = options;

    // Use hybrid search if requested and text is provided
    if (useHybrid && queryText) {
      const { data, error } = await this.adminSupabase
        .rpc('hybrid_search', {
          query_embedding: JSON.stringify(queryEmbedding),
          query_text: queryText,
          match_count: limit,
          text_weight: 0.4,
        });

      if (error) {
        throw new Error(`Hybrid search failed: ${error.message}`);
      }

      // Filter by document_id or project_id if specified
      let results = data || [];
      if (documentId) {
        results = results.filter((r: any) => r.document_id === documentId);
      }
      if (projectId) {
        results = results.filter((r: any) => r.metadata?.project_id === projectId);
      }

      return results;
    }

    // Use vector search
    const { data, error } = await this.adminSupabase
      .rpc('vector_search', {
        query_embedding: JSON.stringify(queryEmbedding),
        match_threshold: threshold,
        match_count: limit,
      });

    if (error) {
      throw new Error(`Vector search failed: ${error.message}`);
    }

    // Filter by document_id or project_id if specified
    let results = data || [];
    if (documentId) {
      results = results.filter((r: any) => r.document_id === documentId);
    }
    if (projectId) {
      results = results.filter((r: any) => r.metadata?.project_id === projectId);
    }

    return results;
  }

  // Backward compatibility wrapper for meeting chunks
  async searchMeetingChunks(
    queryEmbedding: number[],
    options: {
      projectId?: number;
      meetingId?: string;
      limit?: number;
      threshold?: number;
    } = {}
  ) {
    // Call the new searchChunks method
    return this.searchChunks(queryEmbedding, options);
  }

  // Get meeting details with chunks
  async getMeetingWithChunks(meetingId: string) {
    const { data: meeting, error: meetingError } = await this.adminSupabase
      .from('meetings')
      .select('*')
      .eq('id', meetingId)
      .single();

    if (meetingError) {
      throw new Error(`Failed to fetch meeting: ${meetingError.message}`);
    }

    // First check if there's a document for this meeting
    const { data: document, error: docError } = await this.adminSupabase
      .from('documents')
      .select('id')
      .eq('meeting_id', meetingId)
      .single();

    let chunks = [];
    
    if (document && !docError) {
      // Get chunks from the new chunks table
      const { data: chunkData, error: chunksError } = await this.adminSupabase
        .from('chunks')
        .select('*')
        .eq('document_id', document.id)
        .order('chunk_index', { ascending: true });

      if (chunksError) {
        throw new Error(`Failed to fetch chunks: ${chunksError.message}`);
      }
      
      chunks = chunkData || [];
    } else {
      // Try to get chunks where meeting_id is stored in metadata
      const { data: chunkData, error: chunksError } = await this.adminSupabase
        .from('chunks')
        .select('*')
        .filter('metadata->>meeting_id', 'eq', meetingId)
        .order('chunk_index', { ascending: true });

      if (!chunksError) {
        chunks = chunkData || [];
      }
    }

    return {
      meeting,
      chunks,
    };
  }

  // Save chunks with embeddings (for meetings or documents)
  async saveChunks(chunks: Array<{
    document_id?: string;
    chunk_index: number;
    content: string;
    embedding: number[];
    metadata?: any;
    doc_title?: string;
    token_count?: number;
  }>) {
    // Convert embeddings to string format if needed
    const chunksToSave = chunks.map(chunk => ({
      ...chunk,
      embedding: JSON.stringify(chunk.embedding),
    }));

    const { data, error } = await this.adminSupabase
      .from('chunks')
      .insert(chunksToSave)
      .select();

    if (error) {
      throw new Error(`Failed to save chunks: ${error.message}`);
    }

    return data || [];
  }

  // Save meeting chunks with embeddings (backward compatibility)
  async saveMeetingChunks(chunks: Array<{
    meeting_id: string;
    chunk_index: number;
    content: string;
    chunk_type?: string;
    speaker_info?: any;
    start_timestamp?: number;
    end_timestamp?: number;
    embedding: number[];
    metadata?: any;
  }>) {
    // First, create or get a document for this meeting
    const firstChunk = chunks[0];
    if (!firstChunk) return [];
    
    // Check if document exists for this meeting
    const { data: existingDoc } = await this.adminSupabase
      .from('documents')
      .select('id')
      .eq('meeting_id', firstChunk.meeting_id)
      .single();

    let documentId = existingDoc?.id;
    
    if (!documentId) {
      // Create a new document for this meeting
      const { data: meeting } = await this.adminSupabase
        .from('meetings')
        .select('title, project_id')
        .eq('id', firstChunk.meeting_id)
        .single();
        
      const { data: newDoc, error: docError } = await this.adminSupabase
        .from('documents')
        .insert({
          title: meeting?.title || `Meeting ${firstChunk.meeting_id}`,
          type: 'meeting_transcript',
          source: 'meeting',
          meeting_id: firstChunk.meeting_id,
          project_id: meeting?.project_id,
          metadata: { chunk_count: chunks.length },
        })
        .select('id')
        .single();
        
      if (docError) {
        throw new Error(`Failed to create document: ${docError.message}`);
      }
      
      documentId = newDoc.id;
    }
    
    // Transform chunks to new format
    const transformedChunks = chunks.map(chunk => ({
      document_id: documentId,
      chunk_index: chunk.chunk_index,
      content: chunk.content,
      embedding: chunk.embedding,
      metadata: {
        ...chunk.metadata,
        meeting_id: chunk.meeting_id,
        chunk_type: chunk.chunk_type,
        speaker_info: chunk.speaker_info,
        start_timestamp: chunk.start_timestamp,
        end_timestamp: chunk.end_timestamp,
      },
      doc_title: chunks[0]?.metadata?.meeting_title || 'Meeting Transcript',
    }));

    return this.saveChunks(transformedChunks);
  }

  // Delete existing chunks for a document (for re-processing)
  async deleteDocumentChunks(documentId: string) {
    const { error } = await this.adminSupabase
      .from('chunks')
      .delete()
      .eq('document_id', documentId);

    if (error) {
      throw new Error(`Failed to delete chunks: ${error.message}`);
    }
  }

  // Get project details
  async getProject(projectId: number) {
    const { data, error } = await this.adminSupabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .single();

    if (error) {
      throw new Error(`Failed to fetch project: ${error.message}`);
    }

    return data;
  }

  // Get all projects for context
  async getAllProjects() {
    const { data, error } = await this.adminSupabase
      .from('projects')
      .select('id, name, description, phase, team_members, stakeholders')
      .not('name', 'is', null);

    if (error) {
      throw new Error(`Failed to fetch projects: ${error.message}`);
    }

    return data || [];
  }

  // Get recent insights
  async getRecentInsights(limit: number = 20) {
    const { data, error } = await this.adminSupabase
      .from('ai_insights')
      .select(`
        *,
        projects(name),
        documents(title, created_at)
      `)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`Failed to fetch insights: ${error.message}`);
    }

    return data || [];
  }

  // Search across multiple tables
  async hybridSearch(
    query: string,
    options: {
      searchDocuments?: boolean;
      searchProjects?: boolean;
      searchInsights?: boolean;
      projectFilter?: number;
      limit?: number;
    } = {}
  ) {
    const {
      searchDocuments = true,
      searchProjects = true,
      searchInsights = true,
      projectFilter,
      limit = 20,
    } = options;

    const results: any[] = [];

    // Search documents
    if (searchDocuments) {
      let documentQuery = this.adminSupabase
        .from('documents')
        .select('id, title, source, created_at, metadata')
        .or(`title.ilike.%${query}%`)
        .limit(limit);

      if (projectFilter) {
        documentQuery = documentQuery.filter('metadata->>project_id', 'eq', projectFilter.toString());
      }

      const { data: documents } = await documentQuery;
      if (documents) {
        results.push(...documents.map(d => ({ ...d, type: 'document' })));
      }
    }

    // Search projects
    if (searchProjects) {
      const { data: projects } = await this.adminSupabase
        .from('projects')
        .select('id, name, description, phase')
        .or(`name.ilike.%${query}%, description.ilike.%${query}%`)
        .limit(limit);

      if (projects) {
        results.push(...projects.map(p => ({ ...p, type: 'project' })));
      }
    }

    // Search insights
    if (searchInsights) {
      let insightQuery = this.adminSupabase
        .from('ai_insights')
        .select('id, title, description, insight_type, severity')
        .or(`title.ilike.%${query}%, description.ilike.%${query}%`)
        .limit(limit);

      if (projectFilter) {
        insightQuery = insightQuery.eq('project_id', projectFilter);
      }

      const { data: insights } = await insightQuery;
      if (insights) {
        results.push(...insights.map(i => ({ ...i, type: 'insight' })));
      }
    }

    return results;
  }
}