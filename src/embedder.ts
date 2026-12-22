import { Tokenizer } from "@huggingface/tokenizers";
import * as ort from "onnxruntime-web/wasm";

/** Tab titles are short, so there is no need for the model's full 256 tokens. */
const MAX_TOKENS = 64;
const CACHE_LIMIT = 2_000;

/** A unit-length vector, so the dot product of two is their cosine similarity. */
export type Vector = number[];

export interface EmbedderFiles {
  model: Uint8Array;
  tokenizer: object;
  tokenizerConfig: object;
}

/** Turns text into vectors that are close together when the meanings are. */
export class Embedder {
  readonly #session: ort.InferenceSession;
  readonly #tokenizer: Tokenizer;
  readonly #cache = new Map<string, Vector>();

  private constructor(session: ort.InferenceSession, tokenizer: Tokenizer) {
    this.#session = session;
    this.#tokenizer = tokenizer;
  }

  static async load(files: EmbedderFiles): Promise<Embedder> {
    const session = await ort.InferenceSession.create(files.model, { executionProviders: ["wasm"] });
    return new Embedder(session, new Tokenizer(files.tokenizer, files.tokenizerConfig));
  }

  async embed(texts: string[]): Promise<Vector[]> {
    const vectors: Vector[] = [];
    for (const text of texts) {
      let vector = this.#cache.get(text);
      if (!vector) {
        vector = await this.#run(text);
        this.#cache.set(text, vector);
        if (this.#cache.size > CACHE_LIMIT) this.#cache.delete(this.#cache.keys().next().value!);
      }
      vectors.push(vector);
    }
    return vectors;
  }

  async #run(text: string): Promise<Vector> {
    let { ids } = this.#tokenizer.encode(text);
    if (ids.length > MAX_TOKENS) ids = [...ids.slice(0, MAX_TOKENS - 1), ids.at(-1)!];

    const tensor = (value: (id: number) => number) =>
      new ort.Tensor("int64", BigInt64Array.from(ids, (id) => BigInt(value(id))), [1, ids.length]);
    const { last_hidden_state: output } = await this.#session.run({
      input_ids: tensor((id) => id),
      attention_mask: tensor(() => 1),
      token_type_ids: tensor(() => 0),
    });

    // Average the tokens, then scale to unit length.
    const values = output!.data as Float32Array;
    const width = output!.dims[2]!;
    const vector = new Array<number>(width).fill(0);
    values.forEach((value, index) => (vector[index % width]! += value));
    const length = Math.hypot(...vector);
    return vector.map((value) => value / length);
  }
}
