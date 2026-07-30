import { getSupabaseClient } from '@/lib/supabase';

const BUCKET = 'public-products';

export const uploadProductImage = async (file: File): Promise<string> => {
  const supabase = getSupabaseClient();
  const ext = file.name.split('.').pop() ?? 'jpg';
  const path = `${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    cacheControl: '3600',
    upsert: false
  });

  if (error) throw new Error(error.message);

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
};
