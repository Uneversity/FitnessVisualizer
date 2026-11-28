import { prisma } from "../../../../library/prisma";
import { auth } from "@clerk/nextjs/server";

export async function PATCH(request, { params }) {

    const { userId } = await auth();
    if (!userId) {
        return Response.json("Unauthorized", { status: 401 });
    }

    const { id } = await params;        // ← Promise, must await (the gotcha)
    const body = await request.json();

    const result = await prisma.workout.updateMany({
        where: { id: Number(id), userId },     // scoped to THIS user's row
        data: {
            feedback: body.feedback,
            rating: body.rating,
        },
    });

    return Response.json(result);
}