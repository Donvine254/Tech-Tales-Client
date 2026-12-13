import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import prisma from "@/prisma/prisma";

const getCachedBlogTags = unstable_cache(
  () =>
    prisma.blog.findMany({
      select: {
        tags: true,
      },
    }),
  ["blog-tags"],
  { revalidate: 3600, tags: ["blogs"] },
);

export async function GET() {
  try {
    const blogs = await getCachedBlogTags();

    const uniqueTags = new Set();

    blogs.forEach((blog) => {
      const tagsArray = (blog.tags ?? "")
        .split(",")
        .map((tag: string) => tag.trim())
        .filter((tag) => tag.length > 0); // remove empty tags

      for (const tag of tagsArray) {
        uniqueTags.add(tag.toLowerCase());
      }
    });

    const tagsList = Array.from(uniqueTags).sort();

    return NextResponse.json(tagsList);
  } catch (error) {
    const e = error as Error;
    console.log(e.message);
    return NextResponse.error();
  }
}
