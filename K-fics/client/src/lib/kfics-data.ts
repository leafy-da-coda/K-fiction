import type { User } from "@supabase/supabase-js";
import { requireSupabase } from "./supabase";

export type Story = {
  id: number;
  authorId: string;
  title: string;
  summary: string;
  genre: string;
  status: "draft" | "published";
  coverStyle: string;
  createdAt: string;
  updatedAt: string;
  authorName?: string | null;
};

export type Chapter = {
  id: number;
  storyId: number;
  title: string;
  content: string;
  chapterOrder: number;
  createdAt: string;
};

export type StoryWithChapters = Story & { chapters: Chapter[] };

const storyColumns = "id,author_id,title,summary,genre,status,cover_style,created_at,updated_at,author:profiles!stories_author_id_fkey(display_name)";

function mapStory(row: any): Story {
  const author = Array.isArray(row.author) ? row.author[0] : row.author;
  return {
    id: Number(row.id),
    authorId: row.author_id,
    title: row.title,
    summary: row.summary ?? "",
    genre: row.genre ?? "Other",
    status: row.status,
    coverStyle: row.cover_style ?? "coral",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    authorName: author?.display_name ?? null,
  };
}

function mapChapter(row: any): Chapter {
  return {
    id: Number(row.id),
    storyId: Number(row.story_id),
    title: row.title,
    content: row.content,
    chapterOrder: Number(row.chapter_order),
    createdAt: row.created_at,
  };
}

function raise(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export async function listStories(filters: { search?: string; genre?: string } = {}): Promise<Story[]> {
  const { data, error } = await requireSupabase()
    .from("stories")
    .select(storyColumns)
    .eq("status", "published")
    .order("updated_at", { ascending: false })
    .limit(100);
  raise(error);
  let result = (data ?? []).map(mapStory);
  if (filters.genre && filters.genre !== "All stories") {
    result = result.filter(story => story.genre === filters.genre);
  }
  const term = filters.search?.trim().toLocaleLowerCase();
  if (term) {
    result = result.filter(story => [story.title, story.summary, story.genre, story.authorName ?? ""]
      .some(value => value.toLocaleLowerCase().includes(term)));
  }
  return result;
}

export async function getStory(id: number): Promise<StoryWithChapters | null> {
  const client = requireSupabase();
  const { data, error } = await client.from("stories").select(storyColumns).eq("id", id).maybeSingle();
  raise(error);
  if (!data) return null;
  const story = mapStory(data);
  const chaptersResult = await client.from("chapters")
    .select("id,story_id,title,chapter_order,created_at")
    .eq("story_id", id).order("chapter_order", { ascending: true });
  raise(chaptersResult.error);
  return { ...story, chapters: (chaptersResult.data ?? []).map(mapChapter) };
}

export async function getReaderChapter(storyId: number, chapterId: number): Promise<{ story: Story; chapter: Chapter } | null> {
  const client = requireSupabase();
  const { data, error } = await client.from("chapters")
    .select(`id,story_id,title,content,chapter_order,created_at,story:stories!inner(${storyColumns})`)
    .eq("story_id", storyId).eq("id", chapterId).maybeSingle();
  raise(error);
  if (!data) return null;
  const nested = Array.isArray((data as any).story) ? (data as any).story[0] : (data as any).story;
  return { story: mapStory(nested), chapter: mapChapter(data) };
}

export async function listMyStories(): Promise<Story[]> {
  const { data, error } = await requireSupabase().from("stories").select(storyColumns)
    .order("updated_at", { ascending: false });
  raise(error);
  return (data ?? []).map(mapStory);
}

export async function getMyStory(id: number): Promise<StoryWithChapters | null> {
  return getStory(id);
}

export async function createDraft(user: User, title: string): Promise<{ id: number }> {
  const { data, error } = await requireSupabase().from("stories")
    .insert({ author_id: user.id, title, summary: "", genre: "Other", status: "draft" })
    .select("id").single();
  raise(error);
  if (!data) throw new Error("Could not create the story draft.");
  return { id: Number(data.id) };
}

export async function updateStory(id: number, values: { title: string; summary: string; genre: string }): Promise<StoryWithChapters> {
  const { error } = await requireSupabase().from("stories").update(values).eq("id", id);
  raise(error);
  const story = await getStory(id);
  if (!story) throw new Error("Story not found");
  return story;
}

export async function addChapter(storyId: number, title: string, content: string): Promise<{ id: number }> {
  const client = requireSupabase();
  const last = await client.from("chapters").select("chapter_order").eq("story_id", storyId)
    .order("chapter_order", { ascending: false }).limit(1).maybeSingle();
  raise(last.error);
  const { data, error } = await client.from("chapters").insert({
    story_id: storyId,
    title,
    content,
    chapter_order: (Number(last.data?.chapter_order) || 0) + 1,
  }).select("id").single();
  raise(error);
  if (!data) throw new Error("Could not add the chapter.");
  return { id: Number(data.id) };
}

export async function setPublished(id: number, published: boolean): Promise<{ success: true; status: "published" | "draft" }> {
  const { error } = await requireSupabase().from("stories")
    .update({ status: published ? "published" : "draft" }).eq("id", id);
  raise(error);
  return { success: true, status: published ? "published" : "draft" };
}

export async function listLibrary(): Promise<Array<Story & { progressChapterId: number | null }>> {
  const { data, error } = await requireSupabase().from("library_entries")
    .select(`progress_chapter_id,updated_at,story:stories!inner(${storyColumns})`)
    .order("updated_at", { ascending: false });
  raise(error);
  return (data ?? []).flatMap((row: any) => {
    const storyRow = Array.isArray(row.story) ? row.story[0] : row.story;
    if (!storyRow) return [];
    return [{ ...mapStory(storyRow), progressChapterId: row.progress_chapter_id == null ? null : Number(row.progress_chapter_id) }];
  });
}

export async function saveStory(storyId: number, save: boolean): Promise<{ saved: boolean }> {
  const client = requireSupabase();
  if (save) {
    const user = (await client.auth.getUser()).data.user;
    if (!user) throw new Error("Sign in to manage your library.");
    const { error } = await client.from("library_entries").upsert(
      { story_id: storyId, user_id: user.id },
      { onConflict: "user_id,story_id", ignoreDuplicates: true },
    );
    raise(error);
    return { saved: true };
  }
  const user = (await client.auth.getUser()).data.user;
  if (!user) throw new Error("Sign in to manage your library.");
  const { error } = await client.from("library_entries").delete().eq("user_id", user.id).eq("story_id", storyId);
  raise(error);
  return { saved: false };
}

export async function saveProgress(storyId: number, chapterId: number): Promise<{ success: true }> {
  const client = requireSupabase();
  const user = (await client.auth.getUser()).data.user;
  if (!user) throw new Error("Sign in to save your reading progress.");
  const { error } = await client.from("library_entries").upsert(
    { user_id: user.id, story_id: storyId, progress_chapter_id: chapterId },
    { onConflict: "user_id,story_id" },
  );
  raise(error);
  return { success: true };
}
