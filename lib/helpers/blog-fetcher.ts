"use server";
import prisma from "@/prisma/prisma";
import type { BlogResponse, BlogWithUser } from "@/types";
import { blogSelect } from "@/prisma/select";

// return random featured blogs
export const getRandomBlogs = async () => {
  const blogs = await prisma.$queryRaw<BlogWithUser[]>`
  SELECT b.*, json_build_object('username', u.username, 'picture', u.picture) AS author
  FROM "Blog" b
  JOIN "User" u ON b."authorId" = u.id
  WHERE b.status = 'PUBLISHED'
  ORDER BY RANDOM()
  LIMIT 10;
`;
  return blogs;
};

export const fetchBlogs = async ({
  pageParam = 1,
}: {
  pageParam?: number;
}): Promise<BlogResponse> => {
  const limit = 15;
  const page = Math.max(1, Math.floor(pageParam));
  const skip = (page - 1) * limit;
  const where = { status: "PUBLISHED" as const };

  const [data, total] = await Promise.all([
    prisma.blog.findMany({
      where,
      select: blogSelect,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.blog.count({ where }),
  ]);

  return {
    data: data as BlogResponse["data"],
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasNextPage: skip + limit < total,
      nextPage: skip + limit < total ? page + 1 : null,
    },
  };
};
