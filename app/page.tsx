import { redirect } from "next/navigation";

// アプリを開いたら最初は応募管理
export default function Root() {
  redirect("/entry");
}
