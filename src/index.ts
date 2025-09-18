import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';

interface Env {
  OPENAI_API_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ENVIRONMENT?: string;
  MAX_BATCH_SIZE?: string;
  RETRY_ATTEMPTS?: string;
  PROCESSING_TIMEOUT?: string;
}

interface ProjectInsightsRequest {
  documentId?: string;        // Process single document
  batchMode?: boolean;        // Process pending documents
  forceReprocess?: boolean;   // Reprocess completed ones
}

class ProjectInsightsWorker {
  private supabase: ReturnType<typeof createClient>;
  private openai: OpenAI;
  private env: Env;

  constructor(env: Env) {
    this.env = env;
    this.supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
    this.openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  }

  async handleRequest(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      const path = url.pathname;

      // Health check endpoint
      if (path === '/health') {
        return new Response(JSON.stringify({ 
          status: 'healthy', 
          environment: this.env.ENVIRONMENT || 'unknown',
          timestamp: new Date().toISOString()
        }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }

      // Process insights endpoint
      if (path === '/process-insights' && request.method === 'POST') {
        const body: ProjectInsightsRequest = await request.json();
        
        if (body.batchMode) {
          const maxBatch = parseInt(this.env.MAX_BATCH_SIZE || '10');
          const result = await this.processBatch(maxBatch);
          return new Response(JSON.stringify(result), {
            headers: { 'Content-Type': 'application/json' }
          });
        } else if (body.documentId) {
          const result = await this.processDocument(body.documentId, body.forceReprocess);
          return new Response(JSON.stringify(result), {
            headers: { 'Content-Type': 'application/json' }
          });
        } else {
          return new Response(JSON.stringify({ 
            error: 'Missing documentId or batchMode parameter' 
          }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          });
        }
      }

      // Default 404 response
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });

    } catch (error) {
      console.error('Worker error:', error);
      return new Response(JSON.stringify({ 
        error: 'Internal server error',
        message: error instanceof Error ? error.message : 'Unknown error'
      }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }

  async processDocument(documentId: string, forceReprocess = false): Promise<{ success: boolean; message: string; insightsGenerated?: number }> {
    // Placeholder implementation - will be replaced with actual service logic
    return {
      success: true,
      message: `Document ${documentId} processed successfully`,
      insightsGenerated: 0
    };
  }

  async processBatch(limit = 10): Promise<{ processed: number; failed: number; insights: number }> {
    // Placeholder implementation - will be replaced with actual service logic
    return {
      processed: 0,
      failed: 0,
      insights: 0
    };
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const worker = new ProjectInsightsWorker(env);
    return worker.handleRequest(request);
  }
};