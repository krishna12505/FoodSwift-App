
import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import API_BASE_URL from "../config/api";

const API_URL = API_BASE_URL;

export default function ProtectedRoute({
    children,
    allowedRole,
    allowedRoles,
}) {
    const [checking, setChecking] = useState(true);
    const [authorized, setAuthorized] = useState(false);

    useEffect(() => {
        let active = true;

        async function checkAccess() {
            try {
                const token = localStorage.getItem("accessToken");
                const refreshToken = localStorage.getItem("refreshToken");
                const savedUser = localStorage.getItem("user");

                if (!token || !savedUser) {
                    if (active) setChecking(false);
                    return;
                }

                const user = JSON.parse(savedUser);
                const userRole = user?.role;

                const permittedRoles = allowedRoles ||
                    (allowedRole ? [allowedRole] : []);

                if (!permittedRoles.includes(userRole)) {
                    if (active) {
                        setAuthorized(false);
                        setChecking(false);
                    }
                    return;
                }

                let accessToken = token;

                // Verify admin permissions through the backend.
                if (userRole === "admin") {
                    let response = await fetch(
                        `${API_URL}/account/admin/dashboard-stats/`,
                        {
                            headers: {
                                Authorization: `Bearer ${accessToken}`,
                            },
                        }
                    );

                    // Refresh expired access token once.
                    if (response.status === 401 && refreshToken) {
                        const refreshResponse = await fetch(
                            `${API_URL}/account/token/refresh/`,
                            {
                                method: "POST",
                                headers: {
                                    "Content-Type": "application/json",
                                },
                                body: JSON.stringify({
                                    refresh: refreshToken,
                                }),
                            }
                        );

                        if (refreshResponse.ok) {
                            const data = await refreshResponse.json();

                            accessToken = data.access;

                            localStorage.setItem(
                                "accessToken",
                                accessToken
                            );

                            if (data.refresh) {
                                localStorage.setItem(
                                    "refreshToken",
                                    data.refresh
                                );
                            }

                            response = await fetch(
                                `${API_URL}/account/admin/dashboard-stats/`,
                                {
                                    headers: {
                                        Authorization: `Bearer ${accessToken}`,
                                    },
                                }
                            );
                        }
                    }

                    if (active) {
                        setAuthorized(response.ok);
                        setChecking(false);
                    }

                    return;
                }

                // Support roles are checked against their stored role here.
                // Their API requests must still be authorized by Django.
                if (active) {
                    setAuthorized(true);
                    setChecking(false);
                }

            } catch (error) {
                console.error("ProtectedRoute error:", error);

                if (active) {
                    setAuthorized(false);
                    setChecking(false);
                }
            }
        }

        checkAccess();

        return () => {
            active = false;
        };
    }, [allowedRole, allowedRoles]);

    if (checking) {
        return (
            <div className="protected-route-loading">
                Checking access...
            </div>
        );
    }

    if (!authorized) {
        return <Navigate to="/" replace />;
    }

    return children;
}
