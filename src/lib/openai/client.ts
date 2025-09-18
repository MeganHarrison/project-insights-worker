import OpenAI from 'openai';

// GPT Configuration
export interface GPTConfig {
  model: string;
  temperature: number;
  max_tokens: number;
}

export const DEFAULT_GPT_CONFIG: GPTConfig = {
  model: 'gpt-3.5-turbo', // Changed from gpt-4-turbo-preview for compatibility
  temperature: 0.1,
  max_tokens: 4000,
};

// Embedding configuration
export const EMBEDDING_CONFIG = {
  model: 'text-embedding-3-small' as const,
  dimensions: 1536,
} as const;

export class OpenAIClient {
  private openai: OpenAI;

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error('OpenAI API key is required');
    }
    
    this.openai = new OpenAI({
      apiKey,
      // Cloudflare Workers compatibility
      fetch: globalThis.fetch,
    });
  }

  // Generate embeddings for text
  async generateEmbedding(text: string): Promise<number[]> {
    try {
      const response = await this.openai.embeddings.create({
        model: EMBEDDING_CONFIG.model,
        input: text.trim(),
        dimensions: EMBEDDING_CONFIG.dimensions,
      });

      return response.data[0].embedding;
    } catch (error) {
      console.error('Error generating embedding:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Failed to generate embedding: ${errorMessage}`);
    }
  }

  // GPT completion with tools
  async createChatCompletion(
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
    options: {
      reasoning?: 'minimal' | 'medium' | 'high';
      tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
      temperature?: number;
      maxTokens?: number;
      stream?: boolean;
    } = {}
  ) {
    try {
      const response = await this.openai.chat.completions.create({
        model: DEFAULT_GPT_CONFIG.model,
        messages,
        temperature: options.temperature ?? DEFAULT_GPT_CONFIG.temperature,
        max_tokens: options.maxTokens ?? DEFAULT_GPT_CONFIG.max_tokens,
        tools: options.tools,
        tool_choice: options.tools ? 'auto' : undefined,
        stream: options.stream || false,
      });

      return response;
    } catch (error) {
      console.error('Error creating chat completion:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Failed to create chat completion: ${errorMessage}`);
    }
  }

  // Stream chat completion
  async createStreamingCompletion(
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
    options: {
      reasoning?: 'minimal' | 'medium' | 'high';
      tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
      temperature?: number;
      maxTokens?: number;
    } = {}
  ) {
    return this.createChatCompletion(messages, { ...options, stream: true });
  }
}