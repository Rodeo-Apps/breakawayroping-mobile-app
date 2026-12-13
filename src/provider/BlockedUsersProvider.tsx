import React, { createContext, useContext } from "react";
import { useBlockedUsers } from "@/services/supabase/useBlockedUsers";

type BlockedUsersContextValue = ReturnType<typeof useBlockedUsers>;

const BlockedUsersContext = createContext<BlockedUsersContextValue | undefined>(
  undefined,
);

export const BlockedUsersProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const value = useBlockedUsers();
  return (
    <BlockedUsersContext.Provider value={value}>
      {children}
    </BlockedUsersContext.Provider>
  );
};

export const useBlockedUsersContext = (): BlockedUsersContextValue => {
  const ctx = useContext(BlockedUsersContext);
  if (!ctx) {
    throw new Error(
      "useBlockedUsersContext must be used within BlockedUsersProvider",
    );
  }
  return ctx;
};
