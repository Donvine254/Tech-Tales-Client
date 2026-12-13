"use server";
import { revalidatePath, updateTag } from "next/cache";
import prisma from "@/prisma/prisma";
import { BlogData } from "@/types";
import { canPublishBlog, generateDescription } from "../helpers";
import { revalidateTag } from "next/cache";

import { calculateReadingTime, formatDate } from "../utils";
import { revalidateBlog } from "./cache";
import { createBlogVersion } from "./blog-version";
import { isVerifiedUser } from "@/dal/auth-check";
import { BlogStatus, Prisma } from "@/src/generated/prisma/client";
// function to create a new blog

export async function createNewBlog(uuid?: string) {
  const user = await isVerifiedUser();
  try {
    const blog = await prisma.blog.create({
      data: {
        ...(uuid && { uuid }),
        authorId: Number(user.userId),
        title: "Untitled Blog",
        status: "DRAFT",
      },
      select: {
        uuid: true,
        status: true,
        title: true,
        body: true,
        slug: true,
        tags: true,
        image: true,
        audio: true,
        path: true,
        show_comments: true,
        description: true,
        author: {
          select: {
            id: true,
            handle: true,
            username: true,
            picture: true,
          },
        },
      },
    });
    if (blog) {
      return { success: true, data: blog };
    } else {
      return { success: false, message: "blog creation failed" };
    }
  } catch (error) {
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error?.code === "P2002"
    ) {
      const existing = await prisma.blog.findUnique({
        where: { uuid },
        select: {
          uuid: true,
          status: true,
          title: true,
          body: true,
          slug: true,
          tags: true,
          image: true,
          audio: true,
          path: true,
          show_comments: true,
          description: true,
          author: {
            select: {
              id: true,
              handle: true,
              username: true,
              picture: true,
            },
          },
        },
      });
      if (existing) return { success: true, data: existing };
    }

    return { success: false, message: "something went wrong" };
  }
}

// function to save draft blog
export async function SaveDraftBlog(data: BlogData, uuid: string) {
  // Auth check
  const user = await isVerifiedUser();
  let reading_time = 0;
  if (data.body) {
    reading_time = calculateReadingTime(data.body || "");
  }
  // TODO: call function to update blog status
  try {
    const blog = await prisma.blog.update({
      where: { uuid },
      data: {
        ...data,
        image: data.image as Prisma.InputJsonValue,
        description: data.description?.trim()
          ? data.description
          : generateDescription(data.body || ""),
        reading_time,
      },
      select: {
        id: true,
        path: true,
        status: true,
      },
    });
    updateTag(`user-${user.userId}-blogs`);
    updateTag("blogs");
    if (data.path) {
      revalidatePath(`/read/${data.path}`);
    }
    setImmediate(() => {
      createBlogVersion(blog.id);
    });
    return {
      success: true,
      message: "Blog in sync with database",
      data: blog,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return {
          success: false,
          message:
            "Unique constraint violation. A blog with a similar title already exists.",
        };
      }
    }
    const e = error as Error;
    return {
      success: false,
      message: e.message || "Something went wrong",
    };
  }
}
// function to publishblog
export async function publishBlog(
  data: Required<Omit<BlogData, "audio">> & {
    audio?: string | null;
    description?: string | null;
  },
  uuid: string,
) {
  // auth check
  const user = await isVerifiedUser();
  const validation = canPublishBlog(data);
  if (!validation.valid) {
    return {
      success: false,
      message: validation.message,
    };
  }

  try {
    const blog = await prisma.blog.update({
      where: {
        uuid: uuid,
      },
      data: {
        ...data,
        status: "PUBLISHED",
        description: data.description?.trim()
          ? data.description
          : generateDescription(data.body || ""),
        reading_time: calculateReadingTime(data.body || ""),
        image: data.image as Prisma.InputJsonValue,
      },
      select: {
        id: true,
        path: true,
      },
    });
    revalidateBlog(blog.path, user.userId);
    setImmediate(() => {
      createBlogVersion(
        blog.id,
        "Updated blog status to published. No information on detailed changes available",
      );
    });
    return {
      success: true,
      message: "Blog published successfully",
      url: blog.path,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return {
          success: false,
          message:
            "Unique constraint violation. A blog with a similar title already exists.",
        };
      }
    }
    const e = error as Error;
    return {
      success: false,
      message: e.message || "Something went wrong",
    };
  }
}
/* function to delete blog posts. Published blogs can only be archived */
export async function deleteOrArchiveBlog(uuid: string) {
  // auth check
  const user = await isVerifiedUser();
  try {
    // Fetch current blog status
    const blog = await prisma.blog.findUnique({
      where: { uuid },
      select: {
        status: true,
        path: true,
        author: {
          select: { handle: true },
        },
      },
    });
    if (!blog) {
      return {
        success: false,
        message: "Blog not found",
      };
    }
    if (blog.status === "DRAFT" || blog.status === "ARCHIVED") {
      await prisma.blog.delete({
        where: { uuid },
      });
      revalidateTag(`user-${user.userId}-blogs`, "max");
      updateTag("blogs");
      return {
        success: true,
        message: "Draft blog deleted successfully",
      };
    }

    if (blog.status === "PUBLISHED" || blog.status === "UNPUBLISHED") {
      await prisma.blog.update({
        where: { uuid },
        data: {
          status: "ARCHIVED",
        },
      });

      updateTag("blogs");
      return {
        success: true,
        message: "Published blog archived successfully",
      };
    }
    revalidateBlog(blog.path, user.userId);

    return {
      success: false,
      message: `No action taken for blog with status '${blog.status}'`,
    };
  } catch (error) {
    console.error("Error deleting/archiving blog:", error);
    return {
      success: false,
      message: "Failed to delete or archive blog",
    };
  }
}

/*This function only updates the blog status and can be used to archive or publish a blog*/
export async function updateBlogStatus(status: BlogStatus, blogId: number) {
  let blog: any;
  // auth check
  const user = await isVerifiedUser();
  try {
    if (status === "PUBLISHED") {
      blog = await prisma.blog.findUnique({
        where: { id: blogId },
        select: {
          title: true,
          body: true,
          slug: true,
          path: true,
          tags: true,
          image: true,
        },
      });

      if (!blog) {
        return {
          success: false,
          message: "Blog not found.",
        };
      }

      const validation = canPublishBlog(blog);
      if (!validation.valid) {
        return {
          success: false,
          message: validation.message ?? "Blog is not ready to be published.",
        };
      }
    }

    blog = await prisma.blog.update({
      where: { id: blogId },
      data: { status },
      select: {
        path: true,
      },
    });

    revalidateBlog(blog.path, user.userId);
    setImmediate(() => {
      createBlogVersion(
        blogId,
        `Updated blog status to ${status.toLowerCase()} at ${formatDate(
          new Date(),
          true,
        )}`,
      );
    });
    return {
      success: true,
      message: "Blog status updated successfully",
    };
  } catch (error) {
    console.error(error);
    return {
      success: false,
      message: "Error updating blog status",
    };
  }
}
/*This function only updates locks or unlocks the blog conversations to either allow or disallow commenting, existing comments will remain visible*/

export async function toggleDiscussion(id: number, show: boolean) {
  // auth check
  const user = await isVerifiedUser();
  try {
    const blog = await prisma.blog.update({
      where: { id },
      data: {
        show_comments: show,
      },
      select: {
        path: true,
      },
    });
    revalidateBlog(blog.path, user.userId);
    return {
      success: true,
      message: `Blog discussion ${show ? "unlocked" : "locked"} successfully`,
    };
  } catch (error) {
    const e = error as Error;
    console.error("Failed to update blog:", e);
    return {
      success: false,
      message: e.message || "An error occurred while updating the blog",
    };
  }
}
