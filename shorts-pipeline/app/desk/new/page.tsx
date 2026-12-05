import { AngleForm } from "./angle-form";
import { pickAngleAction, proposeAnglesAction } from "./actions";

export default function NewStoryPage() {
  return (
    <main>
      <h1>New story</h1>
      <AngleForm action={proposeAnglesAction} pickAction={pickAngleAction} />
    </main>
  );
}
